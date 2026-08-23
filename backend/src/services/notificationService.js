const prisma = require('../utils/prisma');
const emailService = require('./emailService');
const whatsappService = require('./whatsappService');

// In-app notification is always created and is the system of record — email/WhatsApp are
// best-effort side channels layered on top (spec section 71). A delivery failure or an
// unconfigured channel never blocks the in-app notification or throws back to the caller.
async function notify({ userId, type, title, message, claimId = null }) {
  const notification = await prisma.notification.create({
    data: { userId, type, title, message, claimId },
  });

  const user = await prisma.user.findUnique({ where: { id: userId }, include: { employee: true } });
  if (user) {
    await Promise.all([
      emailService.sendEmail({ to: user.email, subject: title, text: message }),
      whatsappService.sendWhatsApp({ toPhone: user.employee?.phone, message: `${title}\n\n${message}` }),
    ]).catch((err) => console.error('Notification channel delivery error:', err.message));
  }

  return notification;
}

async function notifyMany(userIds, payload) {
  return Promise.all(userIds.filter(Boolean).map((userId) => notify({ ...payload, userId })));
}

module.exports = { notify, notifyMany };
