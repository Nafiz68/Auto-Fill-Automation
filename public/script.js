const form = document.getElementById("autofillForm");
const startBtn = document.getElementById("startBtn");
const statusText = document.getElementById("statusText");
const resultBox = document.getElementById("resultBox");

const fields = {
  formUrl: document.getElementById("formUrl"),
  name: document.getElementById("name"),
  email: document.getElementById("email"),
  phone: document.getElementById("phone"),
  customAnswer: document.getElementById("customAnswer")
};

function setStatus(message, tone = "") {
  statusText.textContent = message;
  statusText.classList.remove("error", "success");

  if (tone) {
    statusText.classList.add(tone);
  }
}

async function loadSavedProfile() {
  try {
    const response = await fetch("/profile");
    if (!response.ok) {
      return;
    }

    const data = await response.json();

    fields.name.value = data.name || "";
    fields.email.value = data.email || "";
    fields.phone.value = data.phone || "";
    fields.customAnswer.value = data.customAnswer || "";
  } catch {
    // Keep UI usable even if loading saved data fails.
  }
}

function payloadFromForm() {
  return {
    formUrl: fields.formUrl.value.trim(),
    name: fields.name.value.trim(),
    email: fields.email.value.trim(),
    phone: fields.phone.value.trim(),
    customAnswer: fields.customAnswer.value.trim()
  };
}

function startProgressTicker() {
  const phases = ["Reading form...", "Analyzing with AI...", "Filling form..."];
  let idx = 0;

  setStatus(phases[idx]);

  return setInterval(() => {
    idx = (idx + 1) % phases.length;
    setStatus(phases[idx]);
  }, 1800);
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  resultBox.textContent = "";

  const payload = payloadFromForm();
  if (!payload.formUrl) {
    setStatus("Please enter a Google Form URL.", "error");
    return;
  }

  startBtn.disabled = true;
  const ticker = startProgressTicker();

  try {
    const response = await fetch("/autofill", {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify(payload)
    });

    const result = await response.json();

    if (!response.ok || !result.success) {
      throw new Error(result.error || "Autofill request failed.");
    }

    setStatus("Autofill complete. Browser session finished.", "success");
    resultBox.textContent = JSON.stringify(
      {
        aiSource: result.aiSource,
        aiReason: result.aiReason,
        filledCount: result.filledCount,
        steps: result.steps,
        detectedQuestions: result.questions,
        mappings: result.mappings
      },
      null,
      2
    );
  } catch (error) {
    setStatus(error.message || "Unexpected error.", "error");
  } finally {
    clearInterval(ticker);
    startBtn.disabled = false;
  }
});

loadSavedProfile();
