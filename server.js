const express = require("express");
const path = require("path");
const fs = require("fs/promises");
const { runAutofill } = require("./automation");

const app = express();
const PORT = process.env.PORT || 3000;
const DATA_FILE = path.join(__dirname, "data.json");
const MIN_RUN_INTERVAL_MS = Number(process.env.MIN_RUN_INTERVAL_MS || 90000);

let isAutofillRunning = false;
let lastAutofillAt = 0;

app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));

// Normalize optional inputs so downstream logic always receives strings.
function normalizeInput(value) {
  return typeof value === "string" ? value.trim() : "";
}

function isValidGoogleFormUrl(formUrl) {
  try {
    const parsed = new URL(formUrl);
    const isFormsGoogle =
      parsed.hostname === "docs.google.com" && parsed.pathname.includes("/forms/");
    const isShortGoogleForm = parsed.hostname === "forms.gle";
    return isFormsGoogle || isShortGoogleForm;
  } catch {
    return false;
  }
}

async function readSavedData() {
  try {
    const file = await fs.readFile(DATA_FILE, "utf-8");
    return JSON.parse(file);
  } catch {
    // First run: there may be no file yet, so return empty defaults.
    return {
      name: "",
      email: "",
      phone: "",
      customAnswer: ""
    };
  }
}

async function saveData(profile) {
  await fs.writeFile(DATA_FILE, JSON.stringify(profile, null, 2), "utf-8");
}

app.get("/profile", async (_req, res) => {
  const saved = await readSavedData();
  res.json(saved);
});

app.post("/autofill", async (req, res) => {
  const formUrl = normalizeInput(req.body.formUrl);
  const name = normalizeInput(req.body.name);
  const email = normalizeInput(req.body.email);
  const phone = normalizeInput(req.body.phone);
  const customAnswer = normalizeInput(req.body.customAnswer);

  if (!formUrl || !isValidGoogleFormUrl(formUrl)) {
    return res.status(400).json({
      success: false,
      error: "Invalid Google Form URL. Please use a valid docs.google.com/forms URL."
    });
  }

  if (isAutofillRunning) {
    return res.status(429).json({
      success: false,
      error: "Autofill is already running. Please wait for the current run to finish."
    });
  }

  const waitMs = MIN_RUN_INTERVAL_MS - (Date.now() - lastAutofillAt);
  if (waitMs > 0) {
    return res.status(429).json({
      success: false,
      error: `Please wait ${Math.ceil(waitMs / 1000)}s before starting another run.`
    });
  }

  const profile = { name, email, phone, customAnswer };
  isAutofillRunning = true;

  try {
    // Persist the last profile so the frontend can auto-fill fields on refresh.
    await saveData(profile);

    const result = await runAutofill({
      formUrl,
      userData: profile
    });

    return res.json({
      success: true,
      ...result
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      error: error.message || "Unexpected server error while autofilling the form."
    });
  } finally {
    lastAutofillAt = Date.now();
    isAutofillRunning = false;
  }
});

app.listen(PORT, () => {
  console.log(`Server running at http://localhost:${PORT}`);
});
