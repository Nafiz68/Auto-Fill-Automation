const { chromium } = require("playwright");
const path = require("path");
const { mapQuestionsWithAI } = require("./ai");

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
    return "";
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

async function extractQuestions(page) {
  // Read each question block and infer its input type from visible controls.
  const rawQuestions = await page.$$eval('[role="listitem"], .Qr7Oae', (blocks) => {
    function clean(text) {
      return (text || "").replace(/\s+/g, " ").trim();
    }

    return blocks
      .map((block, index) => {
        const questionText =
          clean(block.querySelector('.M7eMe, .HoXoMd, [role="heading"]')?.textContent) ||
          clean(block.querySelector('.z12JJ, .L7xk9')?.textContent);

        if (!questionText) {
          return null;
        }

        let type = "unknown";

        if (block.querySelector('textarea, input[type="text"], input[type="email"], input[type="tel"], [role="textbox"]')) {
          type = "text";
        } else if (block.querySelector('[role="radiogroup"], [role="radio"]')) {
          type = "radio";
        } else if (block.querySelector('[role="checkbox"]')) {
          type = "checkbox";
        } else if (block.querySelector('[role="listbox"], [role="combobox"]')) {
          type = "dropdown";
        }

        const options = Array.from(
          block.querySelectorAll('[role="radio"], [role="checkbox"], [role="option"]')
        )
          .map((node) => clean(node.getAttribute("aria-label") || node.textContent))
          .filter(Boolean);

        return {
          index,
          question: questionText,
          type,
          options
        };
      })
      .filter(Boolean);
  });

  const deduped = [];
  const seen = new Set();

  for (const question of rawQuestions) {
    const key = normalize(question.question);
    if (!seen.has(key)) {
      seen.add(key);
      deduped.push(question);
    }
  }

  return deduped;
}

async function isLikelySignInPage(page) {
  const url = page.url().toLowerCase();
  if (url.includes("accounts.google.com") || url.includes("service=wise")) {
    return true;
  }

  const emailInput = page.locator('input[type="email"], input[name="identifier"]');
  if ((await emailInput.count()) > 0) {
    return true;
  }

  const passwordInput = page.locator('input[type="password"]');
  if ((await passwordInput.count()) > 0) {
    return true;
  }

  return false;
}

async function looksLikePermissionOrAuthGate(page) {
  if (await isLikelySignInPage(page)) {
    return true;
  }

  const bodyText = normalize(await page.locator("body").innerText().catch(() => ""));
  const authSignals = [
    "sign in",
    "to continue",
    "need permission",
    "you need permission",
    "this form can only be viewed by users",
    "you need access",
    "account"
  ];

  return authSignals.some((signal) => bodyText.includes(signal));
}

async function waitForQuestionsWithManualSignIn(page, steps) {
  const timeoutMs = 300000;
  const pollMs = 1500;
  const start = Date.now();
  let announcedSignIn = false;

  while (Date.now() - start < timeoutMs) {
    const gated = await looksLikePermissionOrAuthGate(page);
    if (gated && !announcedSignIn) {
      steps.push("Waiting for manual Google sign-in...");
      announcedSignIn = true;
    }

    const questions = await extractQuestions(page);
    if (questions.length > 0) {
      return questions;
    }

    await page.waitForTimeout(pollMs);
  }

  if (announcedSignIn) {
    throw new Error(
      "Timed out waiting for sign-in/form access. Complete sign-in in the opened browser, then retry."
    );
  }

  throw new Error("No questions detected on this Google Form. Verify the link is a responder view URL.");
}

async function fillText(block, answer) {
  const field = block
    .locator('textarea, input[type="text"], input[type="email"], input[type="tel"], [role="textbox"]')
    .first();

  if ((await field.count()) > 0) {
    await field.click();
    await field.fill(answer || "");
    return true;
  }

  return false;
}

async function fillRadio(block, answer) {
  const radios = block.locator('[role="radio"]');
  const count = await radios.count();

  if (!count) {
    return false;
  }

  const options = [];
  for (let i = 0; i < count; i += 1) {
    const label = await radios.nth(i).getAttribute("aria-label");
    options.push(label || `Option ${i + 1}`);
  }

  const chosen = chooseBestOption(answer, options) || options[0];
  let selectedIndex = options.findIndex((opt) => normalize(opt) === normalize(chosen));
  if (selectedIndex < 0) {
    selectedIndex = 0;
  }

  await radios.nth(selectedIndex).click();
  return true;
}

async function fillCheckbox(block, answer) {
  const checkboxes = block.locator('[role="checkbox"]');
  const count = await checkboxes.count();

  if (!count) {
    return false;
  }

  const options = [];
  for (let i = 0; i < count; i += 1) {
    const label = await checkboxes.nth(i).getAttribute("aria-label");
    options.push(label || `Option ${i + 1}`);
  }

  const requestedAnswers = (answer || "")
    .split(/,|\n/)
    .map((item) => item.trim())
    .filter(Boolean);

  const targets = requestedAnswers.length
    ? requestedAnswers.map((item) => chooseBestOption(item, options))
    : [options[0]];

  for (const target of targets) {
    const index = options.findIndex((opt) => normalize(opt) === normalize(target));
    if (index >= 0) {
      await checkboxes.nth(index).click();
    }
  }

  return true;
}

async function fillDropdown(page, block, answer) {
  const dropdown = block.locator('[role="listbox"], [role="combobox"]').first();
  if ((await dropdown.count()) === 0) {
    return false;
  }

  await dropdown.click();
  await page.waitForTimeout(150);

  const optionsLocator = page.locator('[role="option"]');
  const count = await optionsLocator.count();

  if (!count) {
    return false;
  }

  const options = [];
  for (let i = 0; i < count; i += 1) {
    const text = (await optionsLocator.nth(i).innerText()).trim();
    options.push(text);
  }

  const chosen = chooseBestOption(answer, options) || options[0];
  let selectedIndex = options.findIndex((opt) => normalize(opt) === normalize(chosen));
  if (selectedIndex < 0) {
    selectedIndex = 0;
  }

  await optionsLocator.nth(selectedIndex).click();
  return true;
}

async function fillForm(page, questions, mappings) {
  const blocks = await page.$$('[role="listitem"], .Qr7Oae');
  let filledCount = 0;

  // Fill each detected question using the AI/fallback answer map.
  for (const mapping of mappings) {
    const question = questions.find(
      (item) => normalize(item.question) === normalize(mapping.question)
    );

    if (!question) {
      continue;
    }

    const block = blocks[question.index];
    if (!block) {
      continue;
    }

    const answer = mapping.answer || "";
    let filled = false;

    if (question.type === "text") {
      filled = await fillText(block, answer);
    } else if (question.type === "radio") {
      filled = await fillRadio(block, answer);
    } else if (question.type === "checkbox") {
      filled = await fillCheckbox(block, answer);
    } else if (question.type === "dropdown") {
      filled = await fillDropdown(page, block, answer);
    } else {
      filled = await fillText(block, answer);
    }

    if (filled) {
      filledCount += 1;
      await page.waitForTimeout(120);
    }
  }

  return filledCount;
}

async function createAutomationSession(steps) {
  const cdpUrl = process.env.CHROME_CDP_URL;

  if (cdpUrl) {
    steps.push("Connecting to existing Chrome session...");
    const browser = await chromium.connectOverCDP(cdpUrl);
    const context = browser.contexts()[0] || (await browser.newContext());
    const page = context.pages()[0] || (await context.newPage());

    return {
      context,
      page,
      close: async () => {
        // Do not close the user's own Chrome window when connected via CDP.
        await browser.close();
      }
    };
  }

  // Default mode launches managed Chrome for users who do not configure CDP.
  const userDataDir = path.join(__dirname, ".pw-user-data");
  const context = await chromium.launchPersistentContext(userDataDir, {
    headless: false,
    slowMo: 120,
    channel: "chrome"
  });
  const page = context.pages()[0] || (await context.newPage());

  return {
    context,
    page,
    close: async () => {
      await context.close();
    }
  };
}

async function runAutofill({ formUrl, userData }) {
  const steps = [];
  const session = await createAutomationSession(steps);
  const { page } = session;

  try {
    steps.push("Reading form...");
    await page.goto(formUrl, { waitUntil: "domcontentloaded", timeout: 45000 });
    await page.waitForTimeout(1500);

    // Allow user to sign in manually when the form is access-restricted.
    const questions = await waitForQuestionsWithManualSignIn(page, steps);

    steps.push("Analyzing with AI...");
    const aiResult = await mapQuestionsWithAI(questions, userData);

    steps.push("Filling form...");
    const filledCount = await fillForm(page, questions, aiResult.mappings);

    // Keep the browser open briefly so the user can watch the final state.
    await page.waitForTimeout(2500);
    await session.close();

    return {
      steps,
      questions,
      mappings: aiResult.mappings,
      aiSource: aiResult.source,
      aiReason: aiResult.reason || null,
      filledCount
    };
  } catch (error) {
    await session.close();
    throw error;
  }
}

module.exports = {
  runAutofill
};
