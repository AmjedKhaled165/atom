/**
 * Email Generator Service
 * Uses OpenRouter API (Gemini 2.5 Flash) to generate cold outreach emails
 * Direct port of the n8n "Email Generator" agent node
 */

const axios = require('axios');

/**
/**
 * Generate a cold outreach email or DM for a lead
 * @param {Object} lead - Lead object
 * @param {string} myService - The service the user provides (e.g. Web Design)
 * @returns {Promise<string>} The generated email text
 */
async function generateEmail(lead, myService = '') {
  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) throw new Error('OPENROUTER_API_KEY is not set in .env');
  
  const serviceText = myService ? myService : 'أنظمة الذكاء الاصطناعي';

  const prompt = `You are an expert sales copywriter writing in Arabic.
Your task is to write a short, friendly, and highly natural cold outreach message to a potential client.

ABOUT THE POTENTIAL CLIENT:
Name/Title: ${lead.Title || ''}
Category/Industry: ${lead.Category || ''}
Source: ${lead._source || 'maps'} (If 'web', this is a social media/forum post from someone looking for services online. If 'maps', this is a physical business on Google Maps)
Rating: ${lead.Rating || ''} stars from ${lead.Reviews || 0} reviews.

ABOUT YOU (The Sender):
Service you provide: ${serviceText}
Your goal: Get them to reply "نعم" to receive a short custom video explaining how you can help them succeed, get more clients, or solve their problem using ${serviceText}.

CRITICAL INSTRUCTIONS:
1. Write the message ENTIRELY IN ARABIC.
2. Keep it casual, friendly, and VERY short (3-4 short lines max).
3. SMART GREETING: If the Name/Title looks like a job post or is very long (e.g., "مطلوب مصمم مواقع"), DO NOT say "مرحباً فريق مطلوب مصمم مواقع". Instead, say something natural like "مرحباً، رأيت منشوركم بخصوص البحث عن...". If it's a normal business name (e.g., "مطعم التيسير"), say "مرحباً فريق مطعم التيسير،".
4. SOURCE CONTEXT:
   - If Source is 'web': Acknowledge their online post and offer your service as the perfect solution. Do NOT mention reviews or ratings.
   - If Source is 'maps': Compliment their business. If they have > 3 stars, mention their great rating.
5. THE PITCH: Offer to send them a quick video you recorded specifically for them showing how ${serviceText} can benefit them.
6. THE CALL TO ACTION: Tell them to just reply "نعم" to get the video.
7. SIGNATURE: Do NOT include any personal names, English names, or links at the bottom. End with "تحياتي،" only.

Output ONLY the final Arabic message text, without any introductory or concluding remarks.`;

  try {
    const response = await axios.post(
      'https://openrouter.ai/api/v1/chat/completions',
      {
        model: 'google/gemini-2.5-flash',
        max_tokens: 1000,
        messages: [
          {
            role: 'user',
            content: prompt,
          },
        ],
      },
      {
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        timeout: 30000,
      }
    );

    const choice = response.data?.choices?.[0];
    return choice?.message?.content || 'Failed to generate email';
  } catch (err) {
    console.error('[EmailGenerator] Error:', err.message);
    return `Error generating email: ${err.message}`;
  }
}

module.exports = { generateEmail };
