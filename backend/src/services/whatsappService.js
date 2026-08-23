// Meta WhatsApp Business Cloud API. Same pluggable pattern as email/distance — no-ops
// without WHATSAPP_API_TOKEN configured. Sends a plain-text template-free message via the
// Cloud API's /messages endpoint; swap for a template-message payload if your WhatsApp
// Business number requires pre-approved templates outside the 24h customer-service window.
async function sendWhatsApp({ toPhone, message }) {
  const token = process.env.WHATSAPP_API_TOKEN;
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  if (!token || !phoneNumberId) return { sent: false, reason: 'WhatsApp Business API not configured' };
  if (!toPhone) return { sent: false, reason: 'No recipient phone number' };

  try {
    const res = await fetch(`https://graph.facebook.com/v19.0/${phoneNumberId}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ messaging_product: 'whatsapp', to: toPhone, type: 'text', text: { body: message } }),
    });
    const data = await res.json();
    if (!res.ok) return { sent: false, reason: data?.error?.message || `HTTP ${res.status}` };
    return { sent: true, messageId: data?.messages?.[0]?.id };
  } catch (err) {
    console.error('WhatsApp delivery failed:', err.message);
    return { sent: false, reason: err.message };
  }
}

module.exports = { sendWhatsApp };
