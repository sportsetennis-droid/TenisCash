const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { authMiddleware, JWT_SECRET, prisma } = require('../middleware');
const { sendVerificationCode, verifyCode, isPhoneVerified, clearVerified } = require('../whatsapp');
const { sendEmailCode, verifyEmailCode } = require('../email');

const router = express.Router();

function maskPhone(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  return digits.length >= 4 ? `***${digits.slice(-4)}` : '***';
}

// VALIDAÇÃO DE CPF
function validarCPF(cpf) {
  cpf = cpf.replace(/\D/g, '');
  if (cpf.length !== 11) return false;
  if (/^(\d)\1{10}$/.test(cpf)) return false; // CPFs com todos dígitos iguais

  let soma = 0;
  for (let i = 0; i < 9; i++) soma += parseInt(cpf[i]) * (10 - i);
  let resto = (soma * 10) % 11;
  if (resto === 10 || resto === 11) resto = 0;
  if (resto !== parseInt(cpf[9])) return false;

  soma = 0;
  for (let i = 0; i < 10; i++) soma += parseInt(cpf[i]) * (11 - i);
  resto = (soma * 10) % 11;
  if (resto === 10 || resto === 11) resto = 0;
  if (resto !== parseInt(cpf[10])) return false;

  return true;
}

// ENVIAR CÓDIGO WHATSAPP PARA COMPLETAR PERFIL (não verifica duplicidade)
router.post('/send-code-profile', authMiddleware, async (req, res) => {
  try {
    const { phone } = req.body;
    if (!phone) return res.status(400).json({ error: 'Telefone é obrigatório' });
    const cleanPhone = phone.replace(/\D/g, '');
    const result = await sendVerificationCode(cleanPhone);
    console.log(`[auth/send-code] phone=${maskPhone(cleanPhone)} success=${!!result.success} provider=${result.provider || 'none'} error=${result.success ? 'none' : (result.message || 'unknown')}`);
    if (result.success) {
      res.json({ success: true, message: 'Código enviado para seu WhatsApp' });
    } else {
      res.status(400).json({ error: result.message });
    }
  } catch (err) {
    res.status(500).json({ error: 'Erro ao enviar código' });
  }
});

// ENVIAR CÓDIGO DE VERIFICAÇÃO POR WHATSAPP
router.post('/send-code', async (req, res) => {
  try {
    const { phone } = req.body;
    if (!phone) return res.status(400).json({ error: 'Telefone é obrigatório' });

    const cleanPhone = phone.replace(/\D/g, '');
    const existing = await prisma.user.findUnique({ where: { phone: cleanPhone } });
    if (existing && existing.active) return res.status(400).json({ error: 'Telefone já cadastrado' });

    const result = await sendVerificationCode(cleanPhone);
    if (result.success) {
      res.json({ success: true, message: 'Código enviado para seu WhatsApp' });
    } else {
      // WhatsApp fora do ar → sinaliza pra tela oferecer cadastro por e-mail
      res.status(400).json({ error: result.message, whatsappDown: true });
    }
  } catch (err) {
    console.error('Erro ao enviar código:', err);
    res.status(500).json({ error: 'Erro ao enviar código de verificação' });
  }
});

// ENVIAR CÓDIGO DE VERIFICAÇÃO POR EMAIL (para cadastro)
router.post('/send-email-register-code', async (req, res) => {
  try {
    const { email } = req.body;
    if (!email) return res.status(400).json({ error: 'E-mail é obrigatório' });

    const existing = await prisma.user.findFirst({ where: { email, active: true } });
    if (existing) return res.status(400).json({ error: 'E-mail já cadastrado' });

    const result = await sendEmailCode(email);
    if (result.success) {
      res.json({ success: true, message: 'Código enviado para seu e-mail' });
    } else {
      res.status(400).json({ error: result.message });
    }
  } catch (err) {
    console.error('Erro ao enviar código email:', err);
    res.status(500).json({ error: 'Erro ao enviar código' });
  }
});

// VERIFICAR CÓDIGO DE WHATSAPP
router.post('/verify-code', async (req, res) => {
  try {
    const { phone, code } = req.body;
    if (!phone || !code) return res.status(400).json({ error: 'Telefone e código são obrigatórios' });

    const cleanPhone = phone.replace(/\D/g, '');
    const result = verifyCode(cleanPhone, code);

    if (result.valid) {
      res.json({ success: true, verified: true });
    } else {
      res.status(400).json({ error: result.message });
    }
  } catch (err) {
    console.error('Erro ao verificar código:', err);
    res.status(500).json({ error: 'Erro ao verificar código' });
  }
});

// VERIFICAR CÓDIGO DE EMAIL (para cadastro)
router.post('/verify-email-register-code', async (req, res) => {
  try {
    const { email, code } = req.body;
    if (!email || !code) return res.status(400).json({ error: 'E-mail e código são obrigatórios' });

    const result = verifyEmailCode(email, code);
    if (result.valid) {
      res.json({ success: true, verified: true });
    } else {
      res.status(400).json({ error: result.message });
    }
  } catch (err) {
    console.error('Erro ao verificar código email:', err);
    res.status(500).json({ error: 'Erro ao verificar código' });
  }
});

// CADASTRO (telefone ou email)
router.post('/register', async (req, res) => {
  try {
    const { name, phone, email, birthDate, password, lgpdAccepted, registerMethod } = req.body;

    if (!name || !password) return res.status(400).json({ error: 'Nome e senha são obrigatórios' });
    if (!birthDate) return res.status(400).json({ error: 'Data de nascimento é obrigatória' });
    if (!lgpdAccepted) return res.status(400).json({ error: 'Você precisa aceitar os termos de uso e política de privacidade' });
    if (password.length < 4 || password.length > 20) return res.status(400).json({ error: 'Senha deve ter entre 4 e 20 caracteres' });

    if (registerMethod === 'email') {
      if (!email) return res.status(400).json({ error: 'E-mail é obrigatório' });
      const existing = await prisma.user.findFirst({ where: { email, active: true } });
      if (existing) return res.status(400).json({ error: 'E-mail já cadastrado' });
    } else {
      if (!phone) return res.status(400).json({ error: 'Telefone é obrigatório' });
      const cleanPhone = phone.replace(/\D/g, '');
      if (!isPhoneVerified(cleanPhone)) return res.status(400).json({ error: 'Telefone não verificado. Solicite um novo código.' });
      const existing = await prisma.user.findUnique({ where: { phone: cleanPhone } });
      if (existing && existing.active) return res.status(400).json({ error: 'Telefone já cadastrado' });
    }

    const hashedPassword = await bcrypt.hash(password, 10);
    const cleanPhone = phone ? phone.replace(/\D/g, '') : null;

    const user = await prisma.user.create({
      data: {
        name,
        phone: cleanPhone || `email_${Date.now()}`,
        email: email || null,
        birthDate,
        pin: hashedPassword,
        balance: 0,
        lgpdAccepted: true,
        lgpdDate: new Date(),
      }
    });

    if (registerMethod !== 'email' && cleanPhone) {
      clearVerified(cleanPhone);
    }

    const token = jwt.sign({ userId: user.id, role: user.role }, JWT_SECRET, { expiresIn: '30d' });

    res.status(201).json({
      token,
      user: {
        id: user.id,
        name: user.name,
        phone: user.phone,
        balance: user.balance,
        role: user.role,
        profileComplete: user.profileComplete,
        createdAt: user.createdAt,
      }
    });
  } catch (err) {
    console.error('Erro no cadastro:', err);
    res.status(500).json({ error: 'Erro interno no servidor' });
  }
});

// COMPLETAR PERFIL (ganha bônus - bloqueado por CPF mesmo após exclusão)
router.post('/complete-profile', authMiddleware, async (req, res) => {
  try {
    const {
      cpf, email, phone, birthDate, cep, street, number, complement, neighborhood, city, state,
      height, weight, shirtSize, shoeSize,
      sportsPractice, sportsWant, sportsWhere, favBrands
    } = req.body;

    const user = await prisma.user.findUnique({ where: { id: req.userId } });
    if (!user) return res.status(404).json({ error: 'Usuário não encontrado' });
    if (user.profileComplete) return res.status(400).json({ error: 'Perfil já foi completado' });

    if (cpf) {
      // Valida formato do CPF
      if (!validarCPF(cpf)) {
        return res.status(400).json({ error: 'CPF inválido. Verifique os dígitos informados.' });
      }

      // Só bloqueia se CPF está em conta ATIVA de outro usuário
      const existingCpf = await prisma.user.findFirst({ 
        where: { cpf, active: true, NOT: { id: req.userId } } 
      });
      if (existingCpf) return res.status(400).json({ error: 'CPF já cadastrado por outro usuário' });
    }

    let bonusAmount = 0;
    const bonusConfig = await prisma.config.findUnique({ where: { key: 'welcome_bonus' } });
    if (bonusConfig) bonusAmount = parseFloat(bonusConfig.value);

    // Bloqueia bônus se CPF já recebeu antes (mesmo em conta excluída - via deletedCpf)
    let cpfAlreadyReceivedBonus = false;
    if (cpf && bonusAmount > 0) {
      const cpfHistory = await prisma.user.findFirst({
        where: {
          OR: [
            { cpf, welcomeBonus: true },
            { deletedCpf: cpf, welcomeBonus: true }
          ]
        }
      });
      if (cpfHistory) {
        cpfAlreadyReceivedBonus = true;
        bonusAmount = 0;
      }
    }

    const result = await prisma.$transaction(async (tx) => {
      const updated = await tx.user.update({
        where: { id: req.userId },
        data: {
          cpf: cpf || null,
          email: email || user.email || null,
          phone: phone ? phone.replace(/\D/g,'') : user.phone,
          birthDate: birthDate || null,
          cep: cep || null,
          street: street || null,
          number: number || null,
          complement: complement || null,
          neighborhood: neighborhood || null,
          city: city || null,
          state: state || null,
          height: height || null,
          weight: weight || null,
          shirtSize: shirtSize || null,
          shoeSize: shoeSize || null,
          sportsPractice: sportsPractice ? JSON.stringify(sportsPractice) : null,
          sportsWant: sportsWant ? JSON.stringify(sportsWant) : null,
          sportsWhere: sportsWhere ? JSON.stringify(sportsWhere) : null,
          favBrands: favBrands ? JSON.stringify(favBrands) : null,
          profileComplete: true,
          welcomeBonus: bonusAmount > 0,
          balance: { increment: bonusAmount },
        }
      });

      if (bonusAmount > 0) {
        await tx.transaction.create({
          data: {
            type: 'welcome',
            amount: bonusAmount,
            description: 'Bônus por completar perfil',
            receiverId: req.userId,
            balanceAfter: updated.balance,
          }
        });
      }

      return updated;
    });

    let message;
    if (bonusAmount > 0) {
      message = `Perfil completo! Você ganhou T$ ${bonusAmount.toFixed(2)}`;
    } else if (cpfAlreadyReceivedBonus) {
      message = 'Perfil completo! (Bônus de boas-vindas já foi utilizado por este CPF)';
    } else {
      message = 'Perfil completo!';
    }

    res.json({ success: true, message, balance: result.balance, profileComplete: true });
  } catch (err) {
    console.error('Erro ao completar perfil:', err);
    res.status(500).json({ error: 'Erro interno no servidor' });
  }
});

// ATUALIZAR DADOS PESSOAIS (usuário logado)
router.put('/update-profile', authMiddleware, async (req, res) => {
  try {
    const {
      name, birthDate, cep, street, number, complement, neighborhood, city, state,
      height, weight, shirtSize, shoeSize,
      sportsPractice, sportsWant, sportsWhere, favBrands
    } = req.body;

    const user = await prisma.user.findUnique({ where: { id: req.userId } });
    if (!user) return res.status(404).json({ error: 'Usuário não encontrado' });

    const updated = await prisma.user.update({
      where: { id: req.userId },
      data: {
        name: name || user.name,
        birthDate: birthDate || user.birthDate,
        cep: cep !== undefined ? cep : user.cep,
        street: street !== undefined ? street : user.street,
        number: number !== undefined ? number : user.number,
        complement: complement !== undefined ? complement : user.complement,
        neighborhood: neighborhood !== undefined ? neighborhood : user.neighborhood,
        city: city !== undefined ? city : user.city,
        state: state !== undefined ? state : user.state,
        height: height !== undefined ? height : user.height,
        weight: weight !== undefined ? weight : user.weight,
        shirtSize: shirtSize !== undefined ? shirtSize : user.shirtSize,
        shoeSize: shoeSize !== undefined ? shoeSize : user.shoeSize,
        sportsPractice: sportsPractice !== undefined ? JSON.stringify(sportsPractice) : user.sportsPractice,
        sportsWant: sportsWant !== undefined ? JSON.stringify(sportsWant) : user.sportsWant,
        sportsWhere: sportsWhere !== undefined ? JSON.stringify(sportsWhere) : user.sportsWhere,
        favBrands: favBrands !== undefined ? JSON.stringify(favBrands) : user.favBrands,
      }
    });

    res.json({ success: true, message: 'Dados atualizados com sucesso' });
  } catch (err) {
    console.error('Erro ao atualizar perfil:', err);
    res.status(500).json({ error: 'Erro ao atualizar dados' });
  }
});

// LOGIN (telefone ou email)
router.post('/login', async (req, res) => {
  try {
    const { phone, email, password } = req.body || {};

    if (typeof password !== 'string' || !password) return res.status(400).json({ error: 'Senha é obrigatória' });
    if (email != null && typeof email !== 'string') return res.status(400).json({ error: 'Informe telefone ou e-mail' });
    const normalizedEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';

    const includeRich = {
      store: {
        select: { id: true, name: true, code: true, dna: true, mall: true, city: true, state: true }
      },
      partner: {
        select: { id: true, couponCode: true, discountPct: true, commissionPct: true, tier: true, status: true, type: true, totalSales: true, totalCommission: true }
      }
    };

    let user;
    let passwordVerified = false;
    if (normalizedEmail) {
      // Cadastros legados podem compartilhar e-mail. A combinação com a senha
      // precisa identificar uma única conta, sem preferência por ordem ou cargo.
      // Prisma/PostgreSQL usa ILIKE neste filtro: caracteres do endereço
      // precisam ser literais, inclusive %, _ e a própria barra de escape.
      const literalEmail = normalizedEmail.replace(/[_%\\]/g, char => '\\' + char);
      const maxEmailAccounts = 10;
      const matches = await prisma.user.findMany({
        where: { email: { equals: literalEmail, mode: 'insensitive' } },
        include: includeRich,
        take: maxEmailAccounts + 1,
      });
      // Buscar uma conta além do limite evita escolher entre resultados truncados
      // e limita o custo das verificações de senha por tentativa.
      if (!matches.length || matches.length > maxEmailAccounts || matches.some(candidate =>
        typeof candidate.email !== 'string' || candidate.email.toLowerCase() !== normalizedEmail)) {
        return res.status(401).json({ error: 'Credenciais incorretas' });
      }
      let matchingPasswords = 0;
      for (const candidate of matches) {
        if (await bcrypt.compare(password, candidate.pin)) {
          matchingPasswords++;
          user = candidate;
        }
      }
      if (matchingPasswords !== 1) return res.status(401).json({ error: 'Credenciais incorretas' });
      passwordVerified = true;
    } else if (typeof phone === 'string' && phone.trim()) {
      const cleanPhone = phone.replace(/\D/g, '');
      if (!cleanPhone) return res.status(400).json({ error: 'Informe telefone ou e-mail' });
      user = await prisma.user.findUnique({ where: { phone: cleanPhone }, include: includeRich });
    } else {
      return res.status(400).json({ error: 'Informe telefone ou e-mail' });
    }

    if (!user) return res.status(401).json({ error: 'Credenciais incorretas' });
    if (!user.active) return res.status(403).json({ error: 'Conta desativada. Entre em contato com a loja.' });

    const validPassword = passwordVerified || await bcrypt.compare(password, user.pin);
    if (!validPassword) return res.status(401).json({ error: 'Credenciais incorretas' });

    const token = jwt.sign({ userId: user.id, role: user.role }, JWT_SECRET, { expiresIn: '30d' });

    console.log('[auth/login] userId=' + user.id + ' role=' + user.role + ' isPartner=' + !!user.partner);

    res.json({
      token,
      user: {
        id: user.id,
        name: user.name,
        phone: user.phone,
        storeId: user.storeId,
        store: user.store || null,
        balance: user.balance,
        partnerBalance: user.partnerBalance || 0,
        role: user.role,
        profileComplete: user.profileComplete,
        createdAt: user.createdAt,
        partner: user.partner || null,
      }
    });
  } catch (err) {
    // Erros do banco podem incluir parâmetros da consulta. Não registrar
    // credenciais, endereços ou o conteúdo recebido no login.
    console.error('[auth/login] Falha interna na autenticação');
    res.status(500).json({ error: 'Erro interno no servidor' });
  }
});

// PERFIL
router.get('/me', authMiddleware, async (req, res) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.userId },
      include: {
        store: {
          select: { id: true, name: true, code: true, dna: true, mall: true, city: true, state: true }
        },
        partner: {
          select: { id: true, couponCode: true, discountPct: true, commissionPct: true, tier: true, status: true, type: true, totalSales: true, totalCommission: true }
        }
      }
    });
    if (!user) return res.status(404).json({ error: 'Usuário não encontrado' });

    console.log('[auth/me] userId=' + user.id + ' role=' + user.role + ' isPartner=' + !!user.partner);

    res.json({
      // Renova o papel no JWT quando um cliente foi promovido a vendedor
      // enquanto ainda tinha uma sessao antiga aberta.
      token: jwt.sign({ userId: user.id, role: user.role }, JWT_SECRET, { expiresIn: '30d' }),
      user: {
        id: user.id,
        name: user.name,
        phone: user.phone,
        email: user.email,
        cpf: user.cpf,
        balance: user.balance,
        partnerBalance: user.partnerBalance || 0,
        role: user.role,
        profileComplete: user.profileComplete,
        storeId: user.storeId,
        storeIds: user.storeIds || [],
        store: user.store || null,
        birthDate: user.birthDate,
        cep: user.cep,
        street: user.street,
        number: user.number,
        complement: user.complement,
        neighborhood: user.neighborhood,
        city: user.city,
        state: user.state,
        height: user.height,
        weight: user.weight,
        shirtSize: user.shirtSize,
        shoeSize: user.shoeSize,
        sportsPractice: user.sportsPractice ? JSON.parse(user.sportsPractice) : [],
        sportsWant: user.sportsWant ? JSON.parse(user.sportsWant) : [],
        sportsWhere: user.sportsWhere ? JSON.parse(user.sportsWhere) : [],
        favBrands: user.favBrands ? JSON.parse(user.favBrands) : [],
        createdAt: user.createdAt,
        active: user.active,
        partner: user.partner || null,
      }
    });
  } catch (err) {
    console.error('Erro ao buscar perfil:', err);
    res.status(500).json({ error: 'Erro interno no servidor' });
  }
});

// TESTE DE EMAIL
router.get('/test-email', async (req, res) => {
  try {
    const result = await sendEmailCode('sportsetennis@gmail.com');
    res.json(result);
  } catch(err) {
    res.status(500).json({ error: err.message });
  }
});

// ENVIAR CÓDIGO EMAIL (para completar perfil)
router.post('/send-email-code', async (req, res) => {
  try {
    const { email } = req.body;
    if (!email) return res.status(400).json({ error: 'E-mail é obrigatório' });

    const result = await sendEmailCode(email);
    if (result.success) {
      res.json({ success: true, message: 'Código enviado para seu e-mail' });
    } else {
      res.status(400).json({ error: result.message });
    }
  } catch (err) {
    res.status(500).json({ error: 'Erro ao enviar código' });
  }
});

// VERIFICAR CÓDIGO EMAIL (para completar perfil)
router.post('/verify-email-code', async (req, res) => {
  try {
    const { email, code } = req.body;
    if (!email || !code) return res.status(400).json({ error: 'E-mail e código são obrigatórios' });

    const result = verifyEmailCode(email, code);
    if (result.valid) {
      res.json({ success: true, verified: true });
    } else {
      res.status(400).json({ error: result.message });
    }
  } catch (err) {
    res.status(500).json({ error: 'Erro ao verificar código' });
  }
});

// ESQUECI SENHA - ENVIAR CÓDIGO
router.post('/forgot-send-code', async (req, res) => {
  try {
    const { phone, email, method } = req.body;

    let user;
    if (method === 'whatsapp' && phone) {
      const cleanPhone = phone.replace(/\D/g, '');
      user = await prisma.user.findUnique({ where: { phone: cleanPhone } });
      if (!user) return res.status(400).json({ error: 'Telefone não cadastrado' });
      const result = await sendVerificationCode(cleanPhone);
      if (result.success) {
        return res.json({ success: true, message: 'Código enviado para seu WhatsApp' });
      }
      // WhatsApp fora do ar → cai automaticamente no e-mail do cliente, se houver
      if (user.email) {
        const emailResult = await sendEmailCode(user.email);
        if (emailResult.success) {
          const masked = user.email.replace(/^(.).*(@.*)$/, '$1***$2');
          return res.json({ success: true, via: 'email', message: `WhatsApp indisponível — enviamos o código para seu e-mail (${masked})` });
        }
      }
      return res.status(400).json({ error: result.message, whatsappDown: true, hasEmail: !!user.email });
    } else if (method === 'email' && email) {
      user = await prisma.user.findFirst({ where: { email } });
      if (!user) return res.status(400).json({ error: 'E-mail não cadastrado' });
      const result = await sendEmailCode(email);
      if (!result.success) return res.status(400).json({ error: result.message });
      res.json({ success: true, message: 'Código enviado para seu e-mail' });
    } else {
      return res.status(400).json({ error: 'Informe telefone ou e-mail' });
    }
  } catch (err) {
    console.error('Erro forgot-send-code:', err);
    res.status(500).json({ error: 'Erro ao enviar código' });
  }
});

// ESQUECI SENHA - VERIFICAR CÓDIGO
router.post('/forgot-verify', async (req, res) => {
  try {
    const { phone, email, code } = req.body;

    let result;
    let user = null;
    if (phone) {
      const cleanPhone = phone.replace(/\D/g, '');
      user = await prisma.user.findUnique({ where: { phone: cleanPhone } });
      result = verifyCode(cleanPhone, code);
      // WhatsApp fora → forgot-send-code mandou o código pro E-MAIL do cliente. Aceita ele aqui.
      if (!result.valid && user && user.email) {
        const viaEmail = verifyEmailCode(user.email, code);
        if (viaEmail.valid) result = viaEmail;
      }
    } else if (email) {
      user = await prisma.user.findFirst({ where: { email } });
      if (!user) return res.status(400).json({ error: 'E-mail não cadastrado' });
      result = verifyEmailCode(email, code);
    } else {
      return res.status(400).json({ error: 'Informe telefone ou e-mail' });
    }

    if (result.valid && user) {
      // Comprovante de que o código foi validado — o reset SÓ aceita com ele (15 min).
      const resetToken = jwt.sign({ uid: user.id, purpose: 'pwreset' }, JWT_SECRET, { expiresIn: '15m' });
      res.json({ success: true, verified: true, resetToken });
    } else if (result.valid) {
      res.status(400).json({ error: 'Usuário não encontrado' });
    } else {
      res.status(400).json({ error: result.message });
    }
  } catch (err) {
    res.status(500).json({ error: 'Erro ao verificar código' });
  }
});

// ESQUECI SENHA - ALTERAR
router.post('/forgot-reset', async (req, res) => {
  try {
    const { phone, email, password, resetToken } = req.body;
    if (!password || password.length < 4) return res.status(400).json({ error: 'Senha deve ter no mínimo 4 caracteres' });

    // Segurança: só troca a senha de quem validou o código (token do forgot-verify).
    let claim;
    try { claim = jwt.verify(String(resetToken || ''), JWT_SECRET); } catch (e) { claim = null; }
    if (!claim || claim.purpose !== 'pwreset' || !claim.uid) {
      return res.status(401).json({ error: 'Valide o código antes de trocar a senha (ou peça um novo código)' });
    }
    const user = await prisma.user.findUnique({ where: { id: String(claim.uid) } });
    if (!user) return res.status(400).json({ error: 'Usuário não encontrado' });
    if (phone && user.phone !== phone.replace(/\D/g, '')) return res.status(400).json({ error: 'Código não confere com este telefone' });
    if (email && user.email !== email) return res.status(400).json({ error: 'Código não confere com este e-mail' });

    const hashedPassword = await bcrypt.hash(password, 10);
    await prisma.user.update({ where: { id: user.id }, data: { pin: hashedPassword } });

    res.json({ success: true, message: 'Senha alterada com sucesso' });
  } catch (err) {
    res.status(500).json({ error: 'Erro ao alterar senha' });
  }
});

// ALTERAR SENHA (logado)
router.post('/change-password', authMiddleware, async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body;
    if (!currentPassword || !newPassword) return res.status(400).json({ error: 'Senha atual e nova senha são obrigatórias' });
    if (newPassword.length < 4 || newPassword.length > 20) return res.status(400).json({ error: 'Nova senha deve ter entre 4 e 20 caracteres' });

    const user = await prisma.user.findUnique({ where: { id: req.userId } });
    if (!user) return res.status(404).json({ error: 'Usuário não encontrado' });

    const validPassword = await bcrypt.compare(currentPassword, user.pin);
    if (!validPassword) return res.status(400).json({ error: 'Senha atual incorreta' });

    const hashedNew = await bcrypt.hash(newPassword, 10);
    await prisma.user.update({ where: { id: req.userId }, data: { pin: hashedNew } });

    res.json({ success: true, message: 'Senha alterada com sucesso' });
  } catch (err) {
    res.status(500).json({ error: 'Erro ao alterar senha' });
  }
});

// EXCLUIR CONTA (LGPD)
router.delete('/me', authMiddleware, async (req, res) => {
  try {
    const user = await prisma.user.findUnique({ where: { id: req.userId } });
    if (!user) return res.status(404).json({ error: 'Usuário não encontrado' });

    await prisma.user.update({
      where: { id: req.userId },
      data: {
        active: false,
        name: 'Conta excluída',
        phone: `deleted_${Date.now()}`,
        email: null,
        // CPF é apagado mas welcomeBonus e deletedCpf ficam para controle de bônus
        cpf: null,
        deletedCpf: user.cpf || null, // guarda CPF para bloquear bônus futuro
        birthDate: null,
        cep: null, street: null, number: null, complement: null,
        neighborhood: null, city: null, state: null,
        height: null, weight: null, shirtSize: null, shoeSize: null,
        sportsPractice: null, sportsWant: null, sportsWhere: null, favBrands: null,
        balance: 0,
      }
    });

    res.json({ success: true, message: 'Conta excluída com sucesso. Seus dados foram apagados conforme a LGPD.' });
  } catch (err) {
    console.error('Erro ao excluir conta:', err);
    res.status(500).json({ error: 'Erro ao excluir conta' });
  }
});

// =====================================================================
// AUTO-UPDATE DO FISCAL-AGENT DAS LOJAS (mount público de propósito)
// =====================================================================
// O agente da loja NÃO tem JWT — a credencial é o PRÓPRIO AGENT_TOKEN,
// validado contra Store.fiscalAgentToken. Os arquivos servidos são os de
// agents/fiscal-agent, que vêm versionados no repo (presentes no build do
// Railway). É assim que o agente v2.3+ se atualiza sozinho e que o
// instalador público /atualizar-agente.ps1 baixa a versão nova.
const _agPath = require('node:path');
const _agFs = require('node:fs');
const _agCrypto = require('node:crypto');
const { Transform: _CameraUploadTransform } = require('node:stream');
const { pipeline: _cameraUploadPipeline } = require('node:stream/promises');
const _cameraLiveCache = require('../services/cameraLiveCache');
const _cameraSecurityAI = require('../services/cameraSecurityAI');
const AGENT_FILES = ['index.js', 'fiscalSefazDirect.mjs', 'fiscalAcquirers.js', 'supervisor.js', 'monitor.js', 'screencap.cs', 'package.json'];
const agentDir = () => _agPath.join(__dirname, '..', '..', 'agents', 'fiscal-agent');

async function agentTokenOk(req) {
  const tok = String(req.headers['x-agent-token'] || req.query.token || '').trim();
  if (tok.length < 16) return false;
  const store = await prisma.store.findFirst({ where: { fiscalAgentToken: tok }, select: { id: true } });
  return !!store;
}

router.get('/agent-update/manifest', async (req, res) => {
  try {
    if (!(await agentTokenOk(req))) return res.status(401).json({ error: 'token de agente inválido' });
    const idx = _agFs.readFileSync(_agPath.join(agentDir(), 'index.js'), 'utf8');
    // v2.3+: const VERSION = 'x.y-z'; legado: version: 'x.y-z' direto no /health
    const version = (idx.match(/VERSION\s*=\s*'([^']+)'/) || idx.match(/version:\s*'([^']+)'/) || [])[1] || 'desconhecida';
    const files = AGENT_FILES.filter(f => _agFs.existsSync(_agPath.join(agentDir(), f))).map(f => {
      const buf = _agFs.readFileSync(_agPath.join(agentDir(), f));
      return { name: f, sha256: _agCrypto.createHash('sha256').update(buf).digest('hex'), bytes: buf.length };
    });
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.json({ version, files });
  } catch (err) {
    console.error('[agent-update/manifest]', err);
    res.status(500).json({ error: err.message });
  }
});

const _supDownloadPing = new Map();
router.get('/agent-update/file/:name', async (req, res) => {
  try {
    const legacyOk = _agPath.basename(String(req.params.name)) === 'supervisor.js' && !!legacySupervisorStore(req);
    if (!legacyOk && !(await agentTokenOk(req))) return res.status(401).json({ error: 'token de agente inválido' });
    // Supervisor v1.0 tem um defeito: só grava o arquivo se a 1ª tentativa NÃO for 200
    // (ele refaz o download na 2ª). Para esse caso, a 1ª resposta é 409 e a 2ª (em até 60 s) é o arquivo.
    if (_agPath.basename(String(req.params.name)) === 'supervisor.js') {
      const k = _agCrypto.createHash('sha256').update(String(req.headers['x-agent-token'] || '')).digest('hex');
      const last = _supDownloadPing.get(k);
      if (!last || Date.now() - last > 60000) { _supDownloadPing.set(k, Date.now()); return res.status(409).json({ retry: true }); }
      _supDownloadPing.delete(k);
    }
    const name = _agPath.basename(String(req.params.name)); // sem path traversal
    if (!AGENT_FILES.includes(name)) return res.status(404).json({ error: 'arquivo não publicado' });
    const full = _agPath.join(agentDir(), name);
    if (!_agFs.existsSync(full)) return res.status(404).json({ error: 'arquivo ausente no build' });
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.send(_agFs.readFileSync(full));
  } catch (err) {
    console.error('[agent-update/file]', err);
    res.status(500).json({ error: err.message });
  }
});

// =====================================================================
// CANAL DE GESTÃO REMOTA das máquinas das lojas (sem AnyDesk) — mount público.
// O Supervisor de cada máquina faz PULL: bate heartbeat e busca comandos.
// Credencial = o próprio AGENT_TOKEN (validado contra Store.fiscalAgentToken).
// =====================================================================
// Diagnóstico do canal das máquinas (sem segredo): exposto em /api/health → agentControl.
const agentPollState = { ok: 0, invalidToken: 0, errors: 0, lastOkAt: null, lastOkStore: null, lastInvalidAt: null, lastErrorAt: null, lastError: null, byStore: {} };
router.agentPollState = agentPollState;

// Credenciais ANTIGAS dos supervisores (de antes da troca de julho/2026), só pelo
// sha256 — nunca o segredo. Valem APENAS no canal do supervisor (poll, result e
// download do supervisor.js), para a máquina receber a v1.4, que passa a usar
// sozinha a credencial atual do agente da própria máquina. Tirar depois da migração.
const LEGACY_SUPERVISOR_HASHES = {
  '8c87ecc06a2bf48da2193b8e4408b39ba2f3d2a2d2779d88a0e46fa19b37e8d3': 'LOJA02', // DESKTOP-RS4674N
  '83595f217f66615dda56e1e0462236404975e7891b9db5e67a8a07e1d39064dc': 'LOJA05', // sportsetennis
  '6e9678c9de04cde7daa3daa91691ef96c9f7aef2aa515e9431ff61b9d6a03420': 'LOJA01', // DESKTOP
  '3a8e7977560c2c8aba05132bd78d541398c1af74d19ea4fd35453d1671428ab5': 'LOJA03', // DESKTOP-1EV7OD9
};
function legacySupervisorStore(req) {
  const tok = String(req.headers['x-agent-token'] || '').trim();
  if (tok.length < 16) return null;
  const code = LEGACY_SUPERVISOR_HASHES[_agCrypto.createHash('sha256').update(tok).digest('hex')];
  return code ? { id: null, code, legacy: true } : null;
}

async function agentTokenStore(req) {
  const tok = String(req.headers['x-agent-token'] || req.query.token || '').trim();
  if (tok.length < 16) return null;
  return prisma.store.findFirst({ where: { fiscalAgentToken: tok }, select: { id: true, code: true } });
}

// Plano de câmeras por MÁQUINA (hostname): o central manda as ordens sozinho.
// LOJA02 Bessa (DESKTOP-RS4674N) grava com a mesma conta Tapo da Tambaú (sportsetennis).
const CAMERA_PLAN = { 'DESKTOP-RS4674N': { prefix: 'loja02', credFromHost: 'sportsetennis' } };
const _hostStore = {};
// Compara versão por partes inteiras ('1.10' > '1.9'). Nunca parseFloat: parseFloat('1.10') = 1.1 < 1.9.
// Devolve <0, 0 ou >0 (v menor, igual ou maior que min).
function supAtLeast(v, min) {
  const a = String(v || '0').split('.').map(x => parseInt(x, 10) || 0), b = String(min || '0').split('.').map(x => parseInt(x, 10) || 0);
  for (let i = 0; i < Math.max(a.length, b.length); i++) { const d = (a[i] || 0) - (b[i] || 0); if (d) return d; }
  return 0;
}
router.supAtLeast = supAtLeast;
async function cameraPlanTick(storeCode, b) {
  const host = String(b.hostname || '');
  _hostStore[host] = { storeCode, sup: b.supervisorVersion };
  if (supAtLeast(b.supervisorVersion, '1.5') < 0) return;
  const since = new Date(Date.now() - 30 * 60 * 1000);
  // origem: repassa a conta se alguma máquina do plano precisa e o central não tem
  for (const [h, plan] of Object.entries(CAMERA_PLAN)) {
    if (plan.credFromHost === host && !_cameraCred) {
      const recent = await prisma.agentCommand.findFirst({ where: { storeCode, type: 'camera-cred-share', createdAt: { gte: new Date(Date.now() - 10 * 60 * 1000) } } });
      if (!recent) await prisma.agentCommand.create({ data: { storeCode, type: 'camera-cred-share', createdBy: 'auto-camera-' + h } });
    }
  }
  const plan = CAMERA_PLAN[host];
  if (!plan || !_cameraCred) return;
  const tag = 'auto-camera-install-' + host;
  // Supervisor < 1.7: o zip do MediaMTX sobrescreve a configuração na 1ª instalação;
  // a 2ª (com o .exe já baixado) grava a configuração certa. Então são 2 rodadas.
  const precisa = supAtLeast(b.supervisorVersion, '1.7') < 0 ? 2 : 1;
  const feitos = await prisma.agentCommand.count({ where: { createdBy: tag, status: 'done' } });
  const emCurso = await prisma.agentCommand.findFirst({ where: { createdBy: tag, OR: [{ status: 'pending' }, { status: 'sent', updatedAt: { gte: new Date(Date.now() - 20 * 60 * 1000) } }, { createdAt: { gte: new Date(Date.now() - 10 * 60 * 1000) } }, { status: 'failed', createdAt: { gte: since } }] } });
  const done = feitos >= precisa || emCurso;
  if (!done) await prisma.agentCommand.create({ data: { storeCode, type: 'camera-install', args: { prefix: plan.prefix }, createdBy: tag } });
}
router.cameraPlanState = () => ({ hosts: _hostStore, credDisponivel: !!_cameraCred });

let _supVer = null;
function servedSupervisorVersion() {
  if (_supVer !== null) return _supVer;
  try { _supVer = (_agFs.readFileSync(_agPath.join(agentDir(), 'supervisor.js'), 'utf8').match(/const VERSION = '([^']+)'/) || [])[1] || ''; } catch { _supVer = ''; }
  return _supVer;
}

router.post('/agent-control/poll', async (req, res) => {
  try {
    const store = (await agentTokenStore(req)) || legacySupervisorStore(req);
    if (!store) {
      agentPollState.invalidToken++; agentPollState.lastInvalidAt = new Date().toISOString();
      // Só o hash (sha256) da credencial apresentada + hostname: identifica a máquina sem expor segredo.
      try {
        const tok = String(req.headers['x-agent-token'] || '').trim();
        const h = _agCrypto.createHash('sha256').update(tok).digest('hex');
        agentPollState.invalidByHash = agentPollState.invalidByHash || {};
        agentPollState.invalidByHash[h] = { host: (req.body && req.body.hostname) || null, sup: (req.body && req.body.supervisorVersion) || null, len: tok.length, at: new Date().toISOString() };
      } catch (_) {}
      return res.status(401).json({ error: 'token de agente inválido' });
    }
    const b = req.body || {};
    agentPollState.byStore[store.code] = { at: new Date().toISOString(), host: b.hostname || null, sup: b.supervisorVersion || null, legacy: !!store.legacy };
    await prisma.machineHeartbeat.upsert({
      where: { storeCode: store.code },
      update: { hostname: b.hostname || null, agentHealthy: !!b.agentHealthy, agentVersion: b.agentVersion || null, supervisorVersion: b.supervisorVersion || null, lastSeen: new Date() },
      create: { storeCode: store.code, hostname: b.hostname || null, agentHealthy: !!b.agentHealthy, agentVersion: b.agentVersion || null, supervisorVersion: b.supervisorVersion || null },
    });
    // Auto-atualização do supervisor: máquina com versão diferente da que o
    // repositório serve recebe update-supervisor sozinha (no máx. 1 a cada 30 min).
    try {
      const served = servedSupervisorVersion();
      // < 1.7 não se religa depois de se atualizar (a tarefa do Windows não volta):
      // essas máquinas NÃO recebem update remoto, só pegam a versão nova no reinício.
      const supOld = supAtLeast(b.supervisorVersion, '1.7') < 0;
      if (b.supervisorVersion && supOld) {
        await prisma.agentCommand.updateMany({ where: { storeCode: store.code, type: 'update-supervisor', status: 'pending', NOT: { createdBy: { startsWith: 'forcado-' } } }, data: { status: 'failed', result: 'cancelado: supervisor ' + b.supervisorVersion + ' não se religa após atualizar' } }).catch(() => {});
      }
      if (served && b.supervisorVersion && !supOld && String(b.supervisorVersion) !== served) {
        const recent = await prisma.agentCommand.findFirst({ where: { storeCode: store.code, type: 'update-supervisor', createdAt: { gte: new Date(Date.now() - 5 * 60 * 1000) } } });
        if (!recent) await prisma.agentCommand.create({ data: { storeCode: store.code, type: 'update-supervisor', createdBy: 'auto-supervisor-' + served } });
      }
    } catch (e) { console.error('[agent-control/poll] auto-update supervisor', e.message); }
    try { await cameraPlanTick(store.code, b); } catch (e) { console.error('[agent-control/poll] plano de câmeras', e.message); }
    const pending = await prisma.agentCommand.findMany({ where: { storeCode: store.code, status: 'pending' }, orderBy: { createdAt: 'asc' }, take: 5 });
    if (pending.length) await prisma.agentCommand.updateMany({ where: { id: { in: pending.map(c => c.id) } }, data: { status: 'sent' } });
    agentPollState.ok++; agentPollState.lastOkAt = new Date().toISOString(); agentPollState.lastOkStore = store.code;
    res.json({ commands: pending.map(c => ({ id: c.id, type: c.type, args: c.args })) });
  } catch (err) {
    agentPollState.errors++; agentPollState.lastErrorAt = new Date().toISOString(); agentPollState.lastError = String(err && err.message || err).slice(0, 300);
    console.error('[agent-control/poll]', err);
    res.status(500).json({ error: err.message });
  }
});

router.post('/agent-control/result', async (req, res) => {
  try {
    const store = (await agentTokenStore(req)) || legacySupervisorStore(req);
    if (!store) return res.status(401).json({ error: 'token de agente inválido' });
    const { commandId, ok, output } = req.body || {};
    if (!commandId) return res.status(400).json({ error: 'commandId obrigatório' });
    await prisma.agentCommand.updateMany({
      where: { id: String(commandId), storeCode: store.code },
      data: { status: ok ? 'done' : 'failed', result: String(output || '').slice(0, 6000) },
    });
    res.json({ ok: true });
  } catch (err) {
    console.error('[agent-control/result]', err);
    res.status(500).json({ error: err.message });
  }
});

// =====================================================================
// GRAVAÇÃO DE SEGURANÇA — recebe o print puxado da máquina (só o que o dono
// pede; o buffer de 36h fica NA loja). UPLOAD = token do agente. VER = token
// do dono (CAPTURE_VIEW_TOKEN). Capturas centrais rolam em 48h (são temporárias).
// =====================================================================
const _capDir = _agPath.join(process.cwd(), 'captures');
function _viewOk(req) { const k = String(req.query.key || req.headers['x-view-token'] || ''); const exp = process.env.CAPTURE_VIEW_TOKEN || ''; return !!exp && k === exp; }

router.post('/agent-capture', express.raw({ type: '*/*', limit: '25mb' }), async (req, res) => {
  try {
    const store = await agentTokenStore(req);
    if (!store) return res.status(401).json({ error: 'token de agente inválido' });
    const name = _agPath.basename(String(req.headers['x-capture-name'] || '')).replace(/[^A-Za-z0-9._-]/g, '');
    if (!name || !req.body || !req.body.length) return res.status(400).json({ error: 'name/body obrigatório' });
    const dir = _agPath.join(_capDir, store.code);
    _agFs.mkdirSync(dir, { recursive: true });
    _agFs.writeFileSync(_agPath.join(dir, name), req.body);
    try { const lim = Date.now() - 48 * 3600 * 1000; for (const f of _agFs.readdirSync(dir)) { const fp = _agPath.join(dir, f); if (_agFs.statSync(fp).mtimeMs < lim) _agFs.unlinkSync(fp); } } catch {}
    res.json({ ok: true, stored: store.code + '/' + name, bytes: req.body.length });
  } catch (err) { console.error('[agent-capture]', err); res.status(500).json({ error: err.message }); }
});

router.get('/agent-capture/list/:store', (req, res) => {
  if (!_viewOk(req)) return res.status(401).json({ error: 'view token inválido' });
  const dir = _agPath.join(_capDir, _agPath.basename(String(req.params.store)));
  res.json({ files: _agFs.existsSync(dir) ? _agFs.readdirSync(dir).sort() : [] });
});

router.get('/agent-capture/file/:store/:name', (req, res) => {
  if (!_viewOk(req)) return res.status(401).json({ error: 'view token inválido' });
  const full = _agPath.join(_capDir, _agPath.basename(String(req.params.store)), _agPath.basename(String(req.params.name)));
  if (!_agFs.existsSync(full)) return res.status(404).json({ error: 'não achado' });
  res.setHeader('Content-Type', 'image/jpeg');
  res.send(_agFs.readFileSync(full));
});

// =====================================================================
// ARQUIVO PROPRIO DAS CAMERAS — os notebooks das lojas enviam segmentos
// finalizados pelo gravador local. No Railway, os arquivos ficam no volume /data.
// O upload usa o mesmo AGENT_TOKEN individual de cada loja.
// =====================================================================
const _cameraArchiveDir = process.env.CAMERA_ARCHIVE_DIR || (process.platform === 'win32'
  ? _agPath.join(process.cwd(), 'data', 'camera-recordings')
  : '/data/camera-recordings');
const _cameraLiveDir = process.env.CAMERA_LIVE_DIR || (process.platform === 'win32'
  ? _agPath.join(process.cwd(), 'data', 'camera-live')
  : '/data/camera-live');
const _cameraUploadLimit = 90 * 1024 * 1024;
const _cameraLiveUploadLimit = 20 * 1024 * 1024;
// O volume atual tem 50 GB. Mantemos uma folga real para o HLS ao vivo,
// arquivos temporarios e operacoes do sistema, evitando ENOSPC.
const _cameraArchiveMaxBytes = Math.max(1024 * 1024 * 1024, Number(process.env.CAMERA_ARCHIVE_MAX_BYTES || 38 * 1024 * 1024 * 1024));
const _cameraRetentionMs = Math.max(3600000, Number(process.env.CAMERA_CLOUD_RETENTION_HOURS || 24) * 3600000);
let _cameraCleanupRunning = false;

async function _cameraArchiveFiles(dir) {
  const out = [];
  let entries = [];
  try { entries = await _agFs.promises.readdir(dir, { withFileTypes: true }); } catch { return out; }
  for (const entry of entries) {
    const full = _agPath.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...await _cameraArchiveFiles(full));
    else if (entry.isFile() && entry.name.endsWith('.mp4')) {
      try { const stat = await _agFs.promises.stat(full); out.push({ full, size: stat.size, mtimeMs: stat.mtimeMs }); } catch {}
    }
  }
  return out;
}

async function _cleanupCameraArchive() {
  if (_cameraCleanupRunning) return;
  _cameraCleanupRunning = true;
  try {
    const files = await _cameraArchiveFiles(_cameraArchiveDir);
    let deletedCount = 0;
    let deletedBytes = 0;
    const cutoff = Date.now() - _cameraRetentionMs;
    for (const file of files.filter(item => item.mtimeMs < cutoff)) {
      try {
        await _agFs.promises.unlink(file.full);
        file.deleted = true;
        deletedCount += 1;
        deletedBytes += file.size;
      } catch {}
    }
    const active = files.filter(item => !item.deleted).sort((a, b) => a.mtimeMs - b.mtimeMs);
    let total = active.reduce((sum, item) => sum + item.size, 0);
    for (const file of active) {
      if (total <= _cameraArchiveMaxBytes) break;
      try {
        await _agFs.promises.unlink(file.full);
        total -= file.size;
        deletedCount += 1;
        deletedBytes += file.size;
      } catch {}
    }
    if (deletedCount) console.log(`[camera-cleanup] removidos=${deletedCount} bytes=${deletedBytes} restante=${total}`);
  } finally { _cameraCleanupRunning = false; }
}

// A limpeza precisa ocorrer tambem no boot: se o volume lotou enquanto o
// servidor estava parado, nenhum novo upload consegue chegar ao trecho que
// dispara a manutencao normal.
setImmediate(() => _cleanupCameraArchive().catch(err => console.error('[camera-cleanup-startup]', err.message)));

// Repasse da conta das câmeras entre máquinas da rede (mesmo modelo Tapo nas lojas).
// Fica SÓ na memória do servidor por 2 h — nunca em banco, log ou resposta pública.
// Só máquina com credencial de agente válida envia ou lê.
// Persistida CIFRADA (AES-256-GCM, chave derivada do JWT_SECRET) no volume /data,
// para não se perder a cada deploy. Nunca vai para banco, log ou resposta pública.
const _camCredFile = _agPath.join(_cameraArchiveDir, '..', '.camera-cred.bin');
function _camKey() { return _agCrypto.createHash('sha256').update('camera-cred:' + String(process.env.JWT_SECRET || '')).digest(); }
function _saveCamCred(c) {
  try {
    const iv = _agCrypto.randomBytes(12); const ci = _agCrypto.createCipheriv('aes-256-gcm', _camKey(), iv);
    const enc = Buffer.concat([ci.update(JSON.stringify(c), 'utf8'), ci.final()]);
    _agFs.mkdirSync(_agPath.dirname(_camCredFile), { recursive: true });
    _agFs.writeFileSync(_camCredFile, Buffer.concat([iv, ci.getAuthTag(), enc]), { mode: 0o600 });
  } catch (e) { console.error('[camera-cred] não gravou:', e.message); }
}
function _loadCamCred() {
  try {
    const b = _agFs.readFileSync(_camCredFile); const d = _agCrypto.createDecipheriv('aes-256-gcm', _camKey(), b.subarray(0, 12));
    d.setAuthTag(b.subarray(12, 28)); return JSON.parse(Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8'));
  } catch { return null; }
}
let _cameraCred = _loadCamCred();
router.setCameraCred = (user, pass, from) => { _cameraCred = { user: String(user), pass: String(pass), from: from || 'admin', at: Date.now() }; _saveCamCred(_cameraCred); };
router.post('/agent-camera-cred', async (req, res) => {
  try {
    const store = await agentTokenStore(req);
    if (!store) return res.status(401).json({ error: 'token de agente inválido' });
    const u = String((req.body && req.body.user) || ''), pw = String((req.body && req.body.pass) || '');
    if (!u || !pw || u.length > 200 || pw.length > 200) return res.status(400).json({ error: 'conta inválida' });
    _cameraCred = { user: u, pass: pw, from: store.code, at: Date.now() }; _saveCamCred(_cameraCred);
    res.json({ ok: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});
router.get('/agent-camera-cred', async (req, res) => {
  try {
    const store = (await agentTokenStore(req)) || legacySupervisorStore(req);
    if (!store) return res.status(401).json({ error: 'token de agente inválido' });
    if (!_cameraCred) return res.status(404).json({ error: 'sem conta de câmera disponível' });
    res.setHeader('Cache-Control', 'no-store');
    res.json({ user: _cameraCred.user, pass: _cameraCred.pass });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// =====================================================================
// ACESSO REMOTO (RustDesk) — o supervisor da loja instala o RustDesk como
// serviço e manda o ID + a senha permanente (gerada na máquina). A senha fica
// CIFRADA (AES-256-GCM, chave derivada do JWT_SECRET) no volume /data, por
// loja+máquina. Nunca vai para banco, log ou listagem; só o dono revela.
// =====================================================================
const _rdFile = _agPath.join(_cameraArchiveDir, '..', '.rustdesk.bin');
function _rdKey() { return _agCrypto.createHash('sha256').update('rustdesk:' + String(process.env.JWT_SECRET || '')).digest(); }
function _rdSave(m) {
  try {
    const iv = _agCrypto.randomBytes(12); const ci = _agCrypto.createCipheriv('aes-256-gcm', _rdKey(), iv);
    const enc = Buffer.concat([ci.update(JSON.stringify(m), 'utf8'), ci.final()]);
    _agFs.mkdirSync(_agPath.dirname(_rdFile), { recursive: true });
    _agFs.writeFileSync(_rdFile, Buffer.concat([iv, ci.getAuthTag(), enc]), { mode: 0o600 });
  } catch (e) { console.error('[rustdesk] não gravou:', e.message); }
}
function _rdLoad() {
  try {
    const b = _agFs.readFileSync(_rdFile); const d = _agCrypto.createDecipheriv('aes-256-gcm', _rdKey(), b.subarray(0, 12));
    d.setAuthTag(b.subarray(12, 28)); return JSON.parse(Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8')) || {};
  } catch { return {}; }
}
let _rustdesk = _rdLoad();
const _rdHost = (h) => String(h || '').trim().slice(0, 100);
router.get('/agent-rustdesk-config', async (req, res) => {
  try {
    const store = (await agentTokenStore(req)) || legacySupervisorStore(req);
    if (!store) return res.status(401).json({ error: 'token de agente inválido' });
    const e = _rustdesk[store.code + '|' + _rdHost(req.query.host)];
    res.setHeader('Cache-Control', 'no-store');
    res.json({ server: (process.env.RUSTDESK_SERVER || '').trim() || null, key: (process.env.RUSTDESK_KEY || '').trim() || null, hasPassword: !!(e && e.pass), id: (e && e.id) || null });
  } catch (err) { res.status(500).json({ error: err.message }); }
});
router.post('/agent-rustdesk', async (req, res) => {
  try {
    const store = (await agentTokenStore(req)) || legacySupervisorStore(req);
    if (!store) return res.status(401).json({ error: 'token de agente inválido' });
    const b = req.body || {};
    const host = _rdHost(b.host);
    const id = b.id == null ? null : String(b.id).trim();
    const pass = b.password == null ? null : String(b.password);
    if (!host) return res.status(400).json({ error: 'host obrigatório' });
    if (id !== null && !/^[A-Za-z0-9_-]{3,32}$/.test(id)) return res.status(400).json({ error: 'id inválido' });
    if (pass !== null && !/^[A-Za-z0-9]{8,64}$/.test(pass)) return res.status(400).json({ error: 'senha inválida' });
    const k = store.code + '|' + host;
    const cur = _rustdesk[k] || {};
    _rustdesk[k] = { store: store.code, host, id: id || cur.id || null, pass: pass || cur.pass || null, service: b.service ? String(b.service).slice(0, 30) : (cur.service || null), version: b.version ? String(b.version).slice(0, 20) : (cur.version || null), at: new Date().toISOString(), passAt: pass ? new Date().toISOString() : (cur.passAt || null) };
    _rdSave(_rustdesk);
    console.log('[rustdesk] ' + store.code + ' ' + host + ' id=' + (_rustdesk[k].id || '?') + (pass ? ' senha nova' : ''));
    res.json({ ok: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});
// Para o painel do dono (src/routes/security.js): lista SEM senha; revelar é separado.
router.rustdeskList = () => Object.values(_rustdesk).map(e => ({ store: e.store, host: e.host, id: e.id, service: e.service, version: e.version, at: e.at, passAt: e.passAt, hasPassword: !!e.pass }));
router.rustdeskReveal = (store, host) => { const e = _rustdesk[String(store || '').toUpperCase() + '|' + _rdHost(host)]; return e && e.pass ? { id: e.id, password: e.pass } : null; };

router.post('/agent-camera-segment', async (req, res) => {
  let tempFile = null;
  try {
    const store = (await agentTokenStore(req)) || legacySupervisorStore(req);
    if (!store) return res.status(401).json({ error: 'token de agente inválido' });

    const camera = String(req.headers['x-camera-name'] || '').trim().toLowerCase();
    const segmentName = _agPath.basename(String(req.headers['x-segment-name'] || '')).replace(/[^A-Za-z0-9._-]/g, '');
    const expectedCameraPrefix = String(store.code || '').toLowerCase() + '_camera';
    if (!camera.startsWith(expectedCameraPrefix) || !/^loja\d{2}_camera\d+$/.test(camera)) return res.status(400).json({ error: 'câmera inválida' });
    if (!segmentName || !segmentName.endsWith('.mp4')) return res.status(400).json({ error: 'segmento inválido' });

    const announcedLength = Number(req.headers['content-length'] || 0);
    if (announcedLength > _cameraUploadLimit) return res.status(413).json({ error: 'segmento acima de 90 MB' });

    const dir = _agPath.join(_cameraArchiveDir, String(store.code).toUpperCase(), camera);
    await _agFs.promises.mkdir(dir, { recursive: true });
    const finalFile = _agPath.join(dir, segmentName);
    if (_agFs.existsSync(finalFile)) {
      const stat = await _agFs.promises.stat(finalFile);
      return res.json({ ok: true, duplicate: true, stored: `${store.code}/${camera}/${segmentName}`, bytes: stat.size });
    }

    tempFile = finalFile + '.' + _agCrypto.randomBytes(6).toString('hex') + '.part';
    let received = 0;
    const limiter = new _CameraUploadTransform({
      transform(chunk, _encoding, callback) {
        received += chunk.length;
        if (received > _cameraUploadLimit) callback(new Error('UPLOAD_LIMIT'));
        else callback(null, chunk);
      },
    });
    await _cameraUploadPipeline(req, limiter, _agFs.createWriteStream(tempFile, { flags: 'wx' }));
    await _agFs.promises.rename(tempFile, finalFile);
    tempFile = null;
    setImmediate(() => _cleanupCameraArchive().catch(err => console.error('[camera-cleanup]', err.message)));
    res.json({ ok: true, stored: `${store.code}/${camera}/${segmentName}`, bytes: received });
  } catch (err) {
    if (tempFile) { try { await _agFs.promises.unlink(tempFile); } catch {} }
    if (err && err.message === 'UPLOAD_LIMIT') return res.status(413).json({ error: 'segmento acima de 90 MB' });
    console.error('[agent-camera-segment]', err);
    res.status(500).json({ error: 'falha ao armazenar segmento' });
  }
});

// HLS ao vivo na nuvem. O notebook envia pequenos segmentos MPEG-TS e a
// playlist corrente; o painel serve tudo pelo mesmo dominio do TenisCash.
router.post('/agent-camera-live', async (req, res) => {
  let tempFile = null;
  try {
    const store = (await agentTokenStore(req)) || legacySupervisorStore(req);
    if (!store) return res.status(401).json({ error: 'token de agente inválido' });

    const camera = String(req.headers['x-camera-name'] || '').trim().toLowerCase();
    const fileName = _agPath.basename(String(req.headers['x-live-file-name'] || '')).replace(/[^A-Za-z0-9._-]/g, '');
    const expectedCameraPrefix = String(store.code || '').toLowerCase() + '_camera';
    if (!camera.startsWith(expectedCameraPrefix) || !/^loja\d{2}_camera\d+$/.test(camera)) return res.status(400).json({ error: 'câmera inválida' });
    if (!/^(?:index\.m3u8|[A-Fa-f0-9]+_video\d+_(?:init|seg\d+)\.mp4)$/.test(fileName)) return res.status(400).json({ error: 'arquivo HLS inválido' });

    const announcedLength = Number(req.headers['content-length'] || 0);
    if (announcedLength > _cameraLiveUploadLimit) return res.status(413).json({ error: 'arquivo HLS acima de 20 MB' });

    const dir = _agPath.join(_cameraLiveDir, String(store.code).toUpperCase(), camera);
    await _agFs.promises.mkdir(dir, { recursive: true });
    const finalFile = _agPath.join(dir, fileName);
    if (fileName !== 'index.m3u8' && _agFs.existsSync(finalFile)) {
      const stat = await _agFs.promises.stat(finalFile);
      setImmediate(async () => {
        try {
          _cameraLiveCache.set(store.code, camera, fileName, await _agFs.promises.readFile(finalFile));
        } catch {}
      });
      return res.json({ ok: true, duplicate: true, stored: `${store.code}/${camera}/${fileName}`, bytes: stat.size });
    }

    tempFile = finalFile + '.' + _agCrypto.randomBytes(6).toString('hex') + '.part';
    let received = 0;
    const liveChunks = fileName.endsWith('.mp4') ? [] : null;
    const limiter = new _CameraUploadTransform({
      transform(chunk, _encoding, callback) {
        received += chunk.length;
        if (received > _cameraLiveUploadLimit) return callback(new Error('LIVE_UPLOAD_LIMIT'));
        if (liveChunks) liveChunks.push(Buffer.from(chunk));
        callback(null, chunk);
      },
    });
    await _cameraUploadPipeline(req, limiter, _agFs.createWriteStream(tempFile, { flags: 'wx' }));
    await _agFs.promises.rename(tempFile, finalFile);
    tempFile = null;
    if (liveChunks) {
      _cameraLiveCache.set(store.code, camera, fileName, Buffer.concat(liveChunks, received));
    }
    if (fileName === 'index.m3u8') {
      setImmediate(() => {
        try {
          _cameraSecurityAI.onPlaylistUpdated({
            storeCode: store.code,
            camera,
            playlistPath: finalFile,
          });
        } catch (err) {
          console.error('[camera-security-ai/trigger]', err.message);
        }
      });
    }

    const cutoff = Date.now() - 15 * 60 * 1000;
    setImmediate(async () => {
      try {
        let currentInit = '';
        try {
          const playlist = await _agFs.promises.readFile(_agPath.join(dir, 'index.m3u8'), 'utf8');
          const match = playlist.match(/#EXT-X-MAP:.*URI="([^"?]+)(?:\?[^"]*)?"/);
          currentInit = match ? _agPath.basename(match[1]) : '';
        } catch {}
        for (const entry of await _agFs.promises.readdir(dir, { withFileTypes: true })) {
          if (
            !entry.isFile()
            || entry.name === 'index.m3u8'
            || entry.name === currentInit
            || entry.name.endsWith('.part')
          ) continue;
          const full = _agPath.join(dir, entry.name);
          const stat = await _agFs.promises.stat(full);
          if (stat.mtimeMs < cutoff) await _agFs.promises.unlink(full);
        }
      } catch (err) { console.error('[camera-live-cleanup]', err.message); }
    });
    res.json({ ok: true, stored: `${store.code}/${camera}/${fileName}`, bytes: received });
  } catch (err) {
    if (tempFile) { try { await _agFs.promises.unlink(tempFile); } catch {} }
    if (err && err.message === 'LIVE_UPLOAD_LIMIT') return res.status(413).json({ error: 'arquivo HLS acima de 20 MB' });
    if (err && err.code === 'ENOSPC') {
      setImmediate(() => _cleanupCameraArchive().catch(cleanupErr => console.error('[camera-cleanup-enospc]', cleanupErr.message)));
      return res.status(507).json({ error: 'armazenamento em manutencao; tente novamente' });
    }
    console.error('[agent-camera-live]', err);
    res.status(500).json({ error: 'falha ao armazenar transmissão' });
  }
});

module.exports = router;
