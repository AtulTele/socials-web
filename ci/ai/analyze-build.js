const fs = require("fs");

const logPath = process.argv[2] || "build.log";
const reportPath = process.argv[3] || "ai-analysis.md";

// Ollama is the default provider. OpenAI is optional.
const AI_OPENAI_ENABLED = process.env.AI_OPENAI_ENABLED === "true";
const OPENAI_MODEL = process.env.OPENAI_MODEL || "gpt-4.1-mini";
const OPENAI_URL = "https://api.openai.com/v1/responses";

const OLLAMA_MODEL = "qwen2.5:0.5b";
const OLLAMA_URL = "http://ollama:11434/api/generate";

const OPENAI_TIMEOUT_MS = 60000;
const OLLAMA_TIMEOUT_MS = 180000;

function redact(text) {
  return text
    .replace(/Bearer\s+[A-Za-z0-9._~+/-]+=*/gi, "Bearer [REDACTED]")
    .replace(
      /(["']?[A-Z0-9_]*(?:PASSWORD|PASSWD|SECRET|TOKEN|API[_-]?KEY|AUTHORIZATION|ACCESS[_-]?KEY)[A-Z0-9_]*["']?\s*[:=]\s*)(?:"[^"]*"|'[^']*'|[^\s,;]+)/gi,
      "$1[REDACTED]"
    )
    .replace(
      /(mongodb(?:\+srv)?:\/\/[^:\s/]+:)[^@\s]+@/gi,
      "$1[REDACTED]@"
    )
    .replace(
      /(https?:\/\/[^:\s/]+:)[^@\s/]+@/gi,
      "$1[REDACTED]@"
    )
    .replace(
      /(-----BEGIN [A-Z ]*PRIVATE KEY-----)[\s\S]*?(-----END [A-Z ]*PRIVATE KEY-----)/g,
      "$1[REDACTED]$2"
    );
}

// Deterministic checks based on log evidence.
function detectFailure(log) {
  const lines = log.split(/\r?\n/);

  const findLines = (pattern, limit = 5) =>
    lines.filter(line => pattern.test(line)).slice(-limit);

  if (/intentional (test )?failure|controlled failure|deliberate failure/i.test(log)) {
    return {
      classification: "Intentional / controlled test failure",
      rootCause: "The log contains an explicit intentional or controlled failure marker.",
      evidence: findLines(/intentional (test )?failure|controlled failure|deliberate failure/i),
      confidence: "High"
    };
  }

  // Supports quoted and unquoted Node.js missing-module messages.
  const moduleMatch = log.match(
    /Cannot find module\s+(?:'([^']+)'|"([^"]+)"|([^\s'"]+))/
  );

  if (moduleMatch) {
    const missingModule =
      moduleMatch[1] || moduleMatch[2] || moduleMatch[3];

    return {
      classification: "Node.js module resolution failure",
      rootCause: `Node.js could not resolve module "${missingModule}". The log does not establish why it could not be resolved.`,
      evidence: findLines(/Cannot find module|Require stack:/),
      confidence: "High"
    };
  }

  const npmEvidence = findLines(
    /npm ERR!|npm error|ENOTFOUND registry\.npmjs\.org|ECONNREFUSED|EAI_AGAIN/
  );

  if (npmEvidence.length) {
    return {
      classification: "npm installation or registry failure",
      rootCause: "The log contains npm installation or package-registry error evidence. The exact underlying cause requires further inspection.",
      evidence: npmEvidence,
      confidence: "High"
    };
  }

  const dockerEvidence = findLines(
    /failed to solve|failed to build|ERROR: failed|COPY failed|docker build.*failed/i
  );

  if (dockerEvidence.length) {
    return {
      classification: "Docker build failure",
      rootCause: "The log contains evidence of a Docker image build failure. The failing instruction needs to be examined.",
      evidence: dockerEvidence,
      confidence: "High"
    };
  }

  const kubernetesEvidence = findLines(
    /CrashLoopBackOff|ImagePullBackOff|ErrImagePull|CreateContainerConfigError/
  );

  if (kubernetesEvidence.length) {
    return {
      classification: "Kubernetes pod or container startup failure",
      rootCause: "The log contains a Kubernetes pod/container failure status. The underlying cause is not established by the status alone.",
      evidence: kubernetesEvidence,
      confidence: "High"
    };
  }

  return {
    classification: "Unclassified build failure",
    rootCause: "No supported known-error pattern was detected. The available log evidence is insufficient for a confirmed root cause.",
    evidence: findLines(/ERROR|Error:|FATAL|FAILED|Finished: FAILURE/i),
    confidence: "Low"
  };
}

// Conservative AI response validation.
// This is a heuristic guard, not a security boundary or factual guarantee.
function validateAiAnalysis(text, diagnosis) {
  if (!text || !text.trim()) {
    return {
      valid: false,
      reason: "Empty AI response."
    };
  }

  const output = text.trim();

  const forbiddenPromptContent = [
    /QUALITY LIMITS/i,
    /STRICT RULES/i,
    /BEGIN UNTRUSTED LOG/i,
    /END UNTRUSTED LOG/i,
    /UNTRUSTED LOG START/i,
    /UNTRUSTED LOG END/i,
    /No repeated information/i,
    /Maximum 60 words/i,
    /Maximum 80 words/i,
    /No generic prevention advice/i,
    /No additional sections/i,
    /Do not add other sections/i,
    /No claims that you fixed/i
  ];

  if (forbiddenPromptContent.some(pattern => pattern.test(output))) {
    return {
      valid: false,
      reason: "AI repeated internal prompt instructions."
    };
  }

  const unsafeCommandPatterns = [
    /```/,
    /^\s*\$\s+/m,
    /^\s*(npm|npx|yarn|pnpm|pip|apt|apt-get|docker|kubectl|terraform|systemctl)\s+/im,
    /\b(npm|npx|yarn|pnpm)\s+(install|i|add|remove|uninstall)\b/i,
    /\b(apt|apt-get|pip)\s+install\b/i,
    /\b(docker|kubectl|terraform|systemctl)\s+(run|exec|delete|destroy|apply|restart|stop)\b/i,
    /\brm\s+-rf\b/i,
    /\bsudo\s+/i
  ];

  if (unsafeCommandPatterns.some(pattern => pattern.test(output))) {
    return {
      valid: false,
      reason: "AI included an unsupported or potentially unsafe command."
    };
  }

  if (
    diagnosis.classification === "Node.js module resolution failure" &&
    /\b(not installed|missing package|missing dependency|incorrect installation|failed installation)\b/i.test(output)
  ) {
    return {
      valid: false,
      reason: "AI claimed an installation problem that the log does not establish."
    };
  }

  if (
    diagnosis.classification === "Node.js module resolution failure" &&
    /\b(due to|because of|caused by)\b/i.test(output)
  ) {
    return {
      valid: false,
      reason: "AI introduced an unsupported explanation for the module resolution failure."
    };
  }

  // Reject speculative path and module-location explanations.
  if (
    diagnosis.classification === "Node.js module resolution failure" &&
    (
      /\b(?:incorrect|wrong|invalid)\s+(?:file\s+)?(?:path|module name)\b/i.test(output) ||
      /\b(?:path|module name)\s+(?:is|may be|might be|could be)\s+(?:incorrect|wrong|invalid)\b/i.test(output) ||
      /\bnot in (?:the )?(?:correct|right) (?:location|directory|path)\b/i.test(output) ||
      /\b(?:may|might|could) be (?:in|at) (?:the )?(?:wrong|incorrect) (?:location|directory|path)\b/i.test(output)
    )
  ) {
    return {
      valid: false,
      reason: "AI speculated about an incorrect path or module location without supporting evidence."
    };
  }

  const wordCount = output.split(/\s+/).length;

  if (wordCount > 80) {
    return {
      valid: false,
      reason: "AI response exceeded the 80-word validation limit."
    };
  }

  return {
    valid: true,
    reason: "Passed basic validation."
  };
}

// Simple prompt optimized for lightweight local models.
function buildPrompt(diagnosis, evidence, safeLog) {
  return `
You are a Jenkins error explanation assistant.

Explain this confirmed finding in simple English.

Finding:
${diagnosis.rootCause}

Evidence:
${evidence}

Rules:
- Only explain what the finding confirms.
- Do not guess why the error happened.
- Do not invent causes.
- Clearly say when the reason is unknown.
- Do not suggest installation commands or destructive fixes.
- Do not repeat these instructions.
- Maximum 60 words.

Build log:
${safeLog}

Write only the explanation.
`;
}

// Extract text from OpenAI Responses API result.
function extractOpenAIText(result) {
  if (typeof result.output_text === "string" && result.output_text.trim()) {
    return result.output_text.trim();
  }

  const parts = [];

  for (const item of result.output || []) {
    for (const content of item.content || []) {
      if (content.type === "output_text" && content.text) {
        parts.push(content.text);
      }
    }
  }

  return parts.join("\n").trim();
}

// Optional OpenAI cloud API.
async function callOpenAI(prompt) {
  const apiKey = process.env.OPENAI_API_KEY;

  if (!apiKey) {
    throw new Error("OPENAI_API_KEY is not configured.");
  }

  const response = await fetch(OPENAI_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Authorization": `Bearer ${apiKey}`
    },
    body: JSON.stringify({
      model: OPENAI_MODEL,
      input: prompt,
      max_output_tokens: 300
    }),
    signal: AbortSignal.timeout(OPENAI_TIMEOUT_MS)
  });

  if (!response.ok) {
    throw new Error(`OpenAI returned HTTP ${response.status}.`);
  }

  const result = await response.json();

  if (result.status === "incomplete") {
    throw new Error("OpenAI returned an incomplete response.");
  }

  const output = extractOpenAIText(result);

  if (!output) {
    throw new Error("OpenAI returned an empty analysis.");
  }

  return output;
}

// Local Ollama API.
async function callOllama(prompt) {
  const response = await fetch(OLLAMA_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      model: OLLAMA_MODEL,
      prompt,
      stream: false,
      options: {
        temperature: 0.1,
        num_predict: 300
      }
    }),
    signal: AbortSignal.timeout(OLLAMA_TIMEOUT_MS)
  });

  if (!response.ok) {
    throw new Error(`Ollama returned HTTP ${response.status}.`);
  }

  const result = await response.json();

  if (!result.response || !result.response.trim()) {
    throw new Error("Ollama returned an empty analysis.");
  }

  return result.response.trim();
}

// Validate output from either provider.
function acceptCandidate(candidate, diagnosis, provider) {
  const validation = validateAiAnalysis(candidate, diagnosis);

  if (validation.valid) {
    console.log(`${provider} output validation: PASSED`);

    return {
      accepted: true,
      text: candidate,
      provider
    };
  }

  console.log(
    `${provider} output validation: REJECTED - ${validation.reason}`
  );

  return {
    accepted: false,
    reason: validation.reason,
    provider
  };
}

async function main() {
  if (!fs.existsSync(logPath)) {
    throw new Error(`Build log not found: ${logPath}`);
  }

  const originalLog = fs.readFileSync(logPath, "utf8");

  if (!originalLog.trim()) {
    throw new Error("Build log is empty.");
  }

  // Redact before sending log data to any AI provider.
  const safeLog = redact(originalLog).slice(-12000);

  const diagnosis = detectFailure(safeLog);

  const evidence = diagnosis.evidence.length
    ? diagnosis.evidence.map(line => `- ${line}`).join("\n")
    : "- No matching error lines were found.";

  const prompt = buildPrompt(diagnosis, evidence, safeLog);

  let aiAnalysis =
    "AI analysis was unavailable. The deterministic diagnosis remains authoritative.";

  let providerUsed = "None";
  let accepted = false;

  // OpenAI is optional and disabled by default.
  if (AI_OPENAI_ENABLED && process.env.OPENAI_API_KEY) {
    try {
      console.log(`Trying optional OpenAI model: ${OPENAI_MODEL}`);

      const candidate = await callOpenAI(prompt);

      const result = acceptCandidate(
        candidate,
        diagnosis,
        "OpenAI"
      );

      if (result.accepted) {
        aiAnalysis = result.text;
        providerUsed = `OpenAI (${OPENAI_MODEL})`;
        accepted = true;
      } else {
        console.log(`OpenAI analysis rejected: ${result.reason}`);
      }

    } catch (error) {
      console.log(`OpenAI unavailable: ${error.message}`);
    }

  } else if (!AI_OPENAI_ENABLED) {
    console.log("OpenAI is disabled. Using local Ollama only.");

  } else {
    console.log(
      "AI_OPENAI_ENABLED=true but OPENAI_API_KEY is not configured. Skipping OpenAI."
    );
  }

  // Ollama is used when OpenAI is disabled, unavailable or rejected.
  if (!accepted) {
    try {
      console.log(`Trying local Ollama model: ${OLLAMA_MODEL}`);

      const candidate = await callOllama(prompt);

      const result = acceptCandidate(
        candidate,
        diagnosis,
        "Ollama"
      );

      if (result.accepted) {
        aiAnalysis = result.text;
        providerUsed = `Ollama (${OLLAMA_MODEL})`;
        accepted = true;
      } else {
        aiAnalysis =
          `Ollama analysis rejected by quality validation.\n\n` +
          `**Reason:** ${result.reason}`;
      }

    } catch (error) {
      console.log(`Ollama unavailable: ${error.message}`);

      aiAnalysis =
        `AI analysis failed: ${error.message}`;
    }
  }

  if (!accepted) {
    aiAnalysis +=
      "\n\nThe deterministic JavaScript diagnosis above remains authoritative.";
  }

  const report = `# Jenkins AI Build Analysis

**AI provider:** ${providerUsed}

**OpenAI enabled:** ${AI_OPENAI_ENABLED}

**OpenAI model:** ${OPENAI_MODEL}

**Local fallback model:** ${OLLAMA_MODEL}

**Generated:** ${new Date().toISOString()}

## 1. Deterministic diagnosis

**Classification:** ${diagnosis.classification}

**Confirmed root cause / finding:** ${diagnosis.rootCause}

**Detection confidence:** ${diagnosis.confidence}

### Exact log evidence

${evidence}

## 2. Supplementary AI analysis

> AI-generated explanation only. The deterministic diagnosis remains authoritative. No fixes are automatically applied.

${aiAnalysis}
`;

  fs.writeFileSync(reportPath, report, { mode: 0o600 });

  console.log(`AI analysis report generated: ${reportPath}`);
  console.log(`Deterministic classification: ${diagnosis.classification}`);
  console.log(`Detection confidence: ${diagnosis.confidence}`);
  console.log(`AI provider used: ${providerUsed}`);
}

// Export validator and deterministic detector for automated tests.
module.exports = {
  validateAiAnalysis,
  detectFailure
};

// Execute only when run directly.
if (require.main === module) {
  main().catch(error => {
    console.error(`AI analysis failed: ${error.message}`);
    process.exit(1);
  });
}
