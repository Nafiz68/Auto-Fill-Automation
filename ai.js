require("dotenv").config();

const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";
const GROQ_MODEL = process.env.GROQ_MODEL || "llama-3.1-8b-instant";

function normalize(value) {
  return (value || "").toLowerCase().trim();
}

function scoreOption(answer, option) {
  const answerTokens = normalize(answer).split(/\s+/).filter(Boolean);
  const optionText = normalize(option);

  let score = 0;
  for (const token of answerTokens) {
    if (optionText.includes(token)) {
      score += 1;
    }
  }

  if (optionText === normalize(answer)) {
    score += 3;
  }

  return score;
}

function chooseBestOption(answer, options = []) {
  if (!options.length) {
    return answer;
  }

  let best = options[0];
  let bestScore = scoreOption(answer, best);

  for (const option of options.slice(1)) {
    const currentScore = scoreOption(answer, option);
    if (currentScore > bestScore) {
      best = option;
      bestScore = currentScore;
    }
  }

  return best;
}

function defaultAnswerForQuestion(question, type, userData, options = []) {
  const q = normalize(question);

  if (q.includes("name")) {
    return userData.name || "";
  }

  if (q.includes("mail") || q.includes("email")) {
    return userData.email || "";
  }

  if (q.includes("phone") || q.includes("mobile") || q.includes("contact")) {
    return userData.phone || "";
  }

  if (q.includes("about") || q.includes("why") || q.includes("experience") || q.includes("describe")) {
    return userData.customAnswer || "";
  }

  if (type === "radio" || type === "checkbox" || type === "dropdown") {
    return options[0] || "";
  }

  return userData.customAnswer || userData.name || "";
}

function defaultMapQuestions(questions, userData) {
  // Keyword-based fallback mapping used when AI is unavailable.
  return questions.map((item) => ({
    question: item.question,
    answer: defaultAnswerForQuestion(item.question, item.type, userData, item.options)
  }));
}

function parseJsonContent(rawContent) {
  const cleaned = (rawContent || "")
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/```$/i, "")
    .trim();

  return JSON.parse(cleaned);
}

async function mapQuestionsWithAI(questions, userData) {
  const fallbackMappings = defaultMapQuestions(questions, userData);
  const apiKey = process.env.GROQ_API_KEY;

  if (!apiKey) {
    // If no key is configured, continue with deterministic local mapping.
    return {
      mappings: fallbackMappings,
      source: "fallback",
      reason: "Missing GROQ_API_KEY"
    };
  }

  const prompt = `Map each form question to the best answer from this user data:\n${JSON.stringify(
    userData,
    null,
    2
  )}\n\nQuestions:\n${JSON.stringify(questions, null, 2)}\n\nReturn ONLY valid JSON in this format:\n[\n  { "question": "...", "answer": "..." }\n]\n\nRules:\n- Keep answers concise and safe for form filling.\n- For radio/checkbox/dropdown, prefer one of the provided options when available.\n- If unsure, use the closest matching option or an empty string.`;

  try {
    const response = await fetch(GROQ_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        model: GROQ_MODEL,
        messages: [
          {
            role: "system",
            content:
              "You map form questions to user-provided answers. Return strict JSON only, no markdown."
          },
          {
            role: "user",
            content: prompt
          }
        ],
        temperature: 0.2
      })
    });

    if (!response.ok) {
      throw new Error(`Groq API failed with status ${response.status}`);
    }

    const payload = await response.json();
    const content = payload?.choices?.[0]?.message?.content || "[]";
    // Groq can wrap JSON in markdown fences; this parser strips them safely.
    const parsed = parseJsonContent(content);

    if (!Array.isArray(parsed)) {
      throw new Error("Groq response is not an array");
    }

    const mappings = questions.map((q) => {
      const aiEntry = parsed.find(
        (entry) => normalize(entry?.question) === normalize(q.question)
      );
      const suggestedAnswer = aiEntry?.answer || "";

      if (q.type === "radio" || q.type === "checkbox" || q.type === "dropdown") {
        const optionAnswer = chooseBestOption(suggestedAnswer, q.options || []);
        return {
          question: q.question,
          answer: optionAnswer || q.options?.[0] || ""
        };
      }

      return {
        question: q.question,
        answer: suggestedAnswer || defaultAnswerForQuestion(q.question, q.type, userData, q.options)
      };
    });

    return {
      mappings,
      source: "groq"
    };
  } catch (error) {
    return {
      mappings: fallbackMappings,
      source: "fallback",
      reason: error.message || "Groq request failed"
    };
  }
}

module.exports = {
  mapQuestionsWithAI,
  defaultMapQuestions
};
