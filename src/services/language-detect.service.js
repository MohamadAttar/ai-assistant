/**
 * @fileoverview Language Detection Service
 *
 * Heuristic-based programming language detection.
 * Uses keyword patterns, syntax markers, and structural cues
 * to guess the language of a code snippet.
 *
 * @module services/language-detect
 */

'use strict';

/**
 * Full list of supported languages with detection patterns.
 * Each entry has:
 *   - `name`       Display name (matches the review form options)
 *   - `keywords`   Weighted keyword/regex patterns
 *   - `weight`     Base confidence bonus when matched
 */
const LANGUAGE_SIGNATURES = [
  {
    name: 'Python',
    patterns: [
      { regex: /\bdef\s+\w+\s*\(/, weight: 3 },
      { regex: /\bimport\s+\w+/, weight: 2 },
      { regex: /\bfrom\s+\w+\s+import\b/, weight: 4 },
      { regex: /\bprint\s*\(/, weight: 2 },
      { regex: /\bself\.\w+/, weight: 3 },
      { regex: /\belif\b/, weight: 4 },
      { regex: /\bclass\s+\w+.*:/, weight: 2 },
      { regex: /\b(True|False|None)\b/, weight: 2 },
      { regex: /^\s*#[^!]/, weight: 1 },
      { regex: /\brange\s*\(/, weight: 2 },
      { regex: /\blen\s*\(/, weight: 1 },
      { regex: /\blambda\s+\w+\s*:/, weight: 3 },
      { regex: /\bexcept\s+(Exception|\w+Error)/, weight: 4 },
      { regex: /\b__init__\b/, weight: 5 },
      { regex: /:\s*$/, weight: 1 },
    ],
  },
  {
    name: 'Java',
    patterns: [
      { regex: /\bpublic\s+class\s+\w+/, weight: 5 },
      { regex: /\bpublic\s+static\s+void\s+main\b/, weight: 6 },
      { regex: /\bSystem\.out\.print(ln)?\s*\(/, weight: 5 },
      { regex: /\bimport\s+java\./, weight: 6 },
      { regex: /\bString\[\]\s+\w+/, weight: 3 },
      { regex: /\bprivate\s+(static\s+)?(final\s+)?\w+\s+\w+/, weight: 3 },
      { regex: /\b(ArrayList|HashMap|LinkedList)\b/, weight: 4 },
      { regex: /\bnew\s+\w+\s*\(/, weight: 1 },
      { regex: /\bthrows\s+\w+/, weight: 4 },
      { regex: /\bextends\s+\w+/, weight: 3 },
      { regex: /\bimplements\s+\w+/, weight: 3 },
      { regex: /\b@Override\b/, weight: 5 },
    ],
  },
  {
    name: 'C++',
    patterns: [
      { regex: /#include\s*<\w+>/, weight: 5 },
      { regex: /\busing\s+namespace\s+std\b/, weight: 6 },
      { regex: /\bcout\s*<</, weight: 5 },
      { regex: /\bcin\s*>>/, weight: 5 },
      { regex: /\bstd::\w+/, weight: 4 },
      { regex: /\bint\s+main\s*\(/, weight: 3 },
      { regex: /\b(vector|map|set|string)\s*</, weight: 4 },
      { regex: /\bendl\b/, weight: 4 },
      { regex: /\btemplate\s*</, weight: 5 },
      { regex: /\b(nullptr|auto)\b/, weight: 3 },
      { regex: /\bclass\s+\w+\s*\{/, weight: 2 },
      { regex: /#include\s*"/, weight: 3 },
    ],
  },
  {
    name: 'C',
    patterns: [
      { regex: /#include\s*<stdio\.h>/, weight: 6 },
      { regex: /#include\s*<stdlib\.h>/, weight: 5 },
      { regex: /\bprintf\s*\(/, weight: 4 },
      { regex: /\bscanf\s*\(/, weight: 4 },
      { regex: /\bmalloc\s*\(/, weight: 5 },
      { regex: /\bfree\s*\(/, weight: 3 },
      { regex: /\bint\s+main\s*\(/, weight: 3 },
      { regex: /\btypedef\s+struct\b/, weight: 5 },
      { regex: /\bstruct\s+\w+\s*\{/, weight: 3 },
      { regex: /\bsizeof\s*\(/, weight: 2 },
      { regex: /#define\s+\w+/, weight: 2 },
    ],
  },
  {
    name: 'JavaScript',
    patterns: [
      { regex: /\bconst\s+\w+\s*=/, weight: 2 },
      { regex: /\blet\s+\w+\s*=/, weight: 2 },
      { regex: /\bconsole\.(log|error|warn)\s*\(/, weight: 4 },
      { regex: /\bdocument\.\w+/, weight: 4 },
      { regex: /\bwindow\.\w+/, weight: 4 },
      { regex: /=>\s*\{/, weight: 2 },
      { regex: /\bfunction\s+\w+\s*\(/, weight: 2 },
      { regex: /\brequire\s*\(['"]/, weight: 4 },
      { regex: /\bmodule\.exports\b/, weight: 5 },
      { regex: /\basync\s+(function|const|\()/, weight: 2 },
      { regex: /\bawait\s+\w+/, weight: 2 },
      { regex: /\b(undefined|NaN)\b/, weight: 2 },
      { regex: /===|!==/, weight: 2 },
      { regex: /\bPromise\.(all|resolve|reject)\b/, weight: 3 },
    ],
  },
  {
    name: 'TypeScript',
    patterns: [
      { regex: /:\s*(string|number|boolean|any|void)\b/, weight: 3 },
      { regex: /\binterface\s+\w+\s*\{/, weight: 4 },
      { regex: /\btype\s+\w+\s*=/, weight: 3 },
      { regex: /\b(readonly|enum)\b/, weight: 4 },
      { regex: /<\w+(\s*,\s*\w+)*>\s*\(/, weight: 3 },
      { regex: /\bas\s+(string|number|any|\w+)\b/, weight: 3 },
      { regex: /\bconsole\.(log|error)\s*\(/, weight: 1 },
      { regex: /\bimport\s+.*\s+from\s+['"]/, weight: 2 },
      { regex: /\bexport\s+(default|interface|type)\b/, weight: 4 },
    ],
  },
  {
    name: 'C#',
    patterns: [
      { regex: /\busing\s+System\b/, weight: 6 },
      { regex: /\bConsole\.(Write|ReadLine)\b/, weight: 5 },
      { regex: /\bnamespace\s+\w+/, weight: 4 },
      { regex: /\bstatic\s+void\s+Main\s*\(/, weight: 5 },
      { regex: /\b(string|int|bool|var)\s+\w+\s*=/, weight: 2 },
      { regex: /\bList<\w+>/, weight: 3 },
      { regex: /\basync\s+Task\b/, weight: 4 },
      { regex: /\bpublic\s+(override|virtual|abstract)\b/, weight: 4 },
      { regex: /\b(get|set)\s*;\s*/, weight: 3 },
    ],
  },
  {
    name: 'PHP',
    patterns: [
      { regex: /<\?php\b/, weight: 8 },
      { regex: /\$\w+\s*=/, weight: 3 },
      { regex: /\becho\s+/, weight: 3 },
      { regex: /\bfunction\s+\w+\s*\(.*\$/, weight: 4 },
      { regex: /->(\w+)\s*\(/, weight: 3 },
      { regex: /\barray\s*\(/, weight: 3 },
      { regex: /\$this->/, weight: 4 },
      { regex: /\b(isset|empty|unset)\s*\(\s*\$/, weight: 4 },
      { regex: /\bforeach\s*\(\s*\$/, weight: 4 },
    ],
  },
  {
    name: 'Ruby',
    patterns: [
      { regex: /\bputs\s+/, weight: 3 },
      { regex: /\bdef\s+\w+/, weight: 2 },
      { regex: /\bend\b/, weight: 1 },
      { regex: /\battr_(reader|writer|accessor)\b/, weight: 6 },
      { regex: /\bdo\s*\|/, weight: 4 },
      { regex: /\brequire\s+['"]/, weight: 3 },
      { regex: /\b(nil|unless|until)\b/, weight: 4 },
      { regex: /\b\w+\.each\s*(do|\{)/, weight: 3 },
      { regex: /@\w+\s*=/, weight: 2 },
    ],
  },
  {
    name: 'Go',
    patterns: [
      { regex: /\bpackage\s+main\b/, weight: 6 },
      { regex: /\bfunc\s+main\s*\(\)/, weight: 5 },
      { regex: /\bfmt\.(Print|Scan)/, weight: 5 },
      { regex: /\bimport\s+\(/, weight: 3 },
      { regex: /\b:=\s*/, weight: 3 },
      { regex: /\bfunc\s+\(\w+\s+\*?\w+\)/, weight: 5 },
      { regex: /\bdefer\s+/, weight: 5 },
      { regex: /\bgo\s+\w+/, weight: 4 },
      { regex: /\bchan\s+\w+/, weight: 5 },
      { regex: /\bgoroutine\b/, weight: 4 },
    ],
  },
  {
    name: 'Rust',
    patterns: [
      { regex: /\bfn\s+main\s*\(\)/, weight: 5 },
      { regex: /\blet\s+mut\s+\w+/, weight: 5 },
      { regex: /\bprintln!\s*\(/, weight: 6 },
      { regex: /\bimpl\s+\w+/, weight: 5 },
      { regex: /\b(Option|Result|Vec|String)\b/, weight: 3 },
      { regex: /\b(pub|mod|use|crate)\b/, weight: 3 },
      { regex: /\b&(mut\s+)?\w+/, weight: 2 },
      { regex: /\bmatch\s+\w+\s*\{/, weight: 3 },
      { regex: /\b(unwrap|expect)\s*\(/, weight: 3 },
    ],
  },
  {
    name: 'Swift',
    patterns: [
      { regex: /\bimport\s+Foundation\b/, weight: 6 },
      { regex: /\bvar\s+\w+\s*:\s*\w+/, weight: 3 },
      { regex: /\blet\s+\w+\s*:\s*\w+/, weight: 3 },
      { regex: /\bprint\s*\(/, weight: 2 },
      { regex: /\bfunc\s+\w+\s*\(.*\)\s*->\s*\w+/, weight: 4 },
      { regex: /\bguard\s+let\b/, weight: 6 },
      { regex: /\bif\s+let\b/, weight: 3 },
      { regex: /\bstruct\s+\w+\s*\{/, weight: 2 },
      { regex: /\bprotocol\s+\w+/, weight: 4 },
    ],
  },
  {
    name: 'Kotlin',
    patterns: [
      { regex: /\bfun\s+main\s*\(/, weight: 5 },
      { regex: /\bprintln\s*\(/, weight: 2 },
      { regex: /\bval\s+\w+\s*[:=]/, weight: 3 },
      { regex: /\bvar\s+\w+\s*[:=]/, weight: 2 },
      { regex: /\bfun\s+\w+\s*\(/, weight: 3 },
      { regex: /\bwhen\s*\(/, weight: 4 },
      { regex: /\bdata\s+class\b/, weight: 6 },
      { regex: /\b(listOf|mapOf|setOf)\b/, weight: 5 },
      { regex: /\bcompanion\s+object\b/, weight: 6 },
    ],
  },
  {
    name: 'Dart',
    patterns: [
      { regex: /\bvoid\s+main\s*\(\)/, weight: 3 },
      { regex: /\bprint\s*\(/, weight: 1 },
      { regex: /\bimport\s+'package:/, weight: 6 },
      { regex: /\b(Widget|StatelessWidget|StatefulWidget)\b/, weight: 6 },
      { regex: /\b@override\b/, weight: 2 },
      { regex: /\bfinal\s+\w+\s+\w+/, weight: 2 },
      { regex: /\basync\s*\*?\s*(sync\s*\*)?\s*{/, weight: 2 },
    ],
  },
  {
    name: 'R',
    patterns: [
      { regex: /\b<-\s*/, weight: 5 },
      { regex: /\blibrary\s*\(/, weight: 5 },
      { regex: /\b(data\.frame|ggplot|mutate|filter)\b/, weight: 5 },
      { regex: /\bfunction\s*\(/, weight: 2 },
      { regex: /\bcat\s*\(/, weight: 2 },
      { regex: /\b(sapply|lapply|tapply)\b/, weight: 5 },
      { regex: /%>%/, weight: 6 },
    ],
  },
  {
    name: 'Scala',
    patterns: [
      { regex: /\bobject\s+\w+/, weight: 4 },
      { regex: /\bdef\s+main\s*\(/, weight: 3 },
      { regex: /\bval\s+\w+\s*[:=]/, weight: 2 },
      { regex: /\bvar\s+\w+\s*[:=]/, weight: 2 },
      { regex: /\bprintln\s*\(/, weight: 1 },
      { regex: /\bcase\s+class\b/, weight: 6 },
      { regex: /\bimport\s+scala\./, weight: 5 },
      { regex: /\btrait\s+\w+/, weight: 4 },
    ],
  },
  {
    name: 'Perl',
    patterns: [
      { regex: /\buse\s+strict\b/, weight: 4 },
      { regex: /\buse\s+warnings\b/, weight: 4 },
      { regex: /\bmy\s+\$\w+/, weight: 5 },
      { regex: /\bprint\s+"/, weight: 2 },
      { regex: /\bsub\s+\w+\s*\{/, weight: 4 },
      { regex: /\$_/, weight: 3 },
      { regex: /=~\s*\//, weight: 5 },
    ],
  },
  {
    name: 'Lua',
    patterns: [
      { regex: /\blocal\s+\w+\s*=/, weight: 4 },
      { regex: /\bfunction\s+\w+\s*\(/, weight: 2 },
      { regex: /\bprint\s*\(/, weight: 1 },
      { regex: /\bend\b/, weight: 1 },
      { regex: /\bthen\b/, weight: 2 },
      { regex: /\brepeat\b.*\buntil\b/, weight: 5 },
      { regex: /\brequire\s*\(?\s*['"]/, weight: 2 },
    ],
  },
  {
    name: 'Haskell',
    patterns: [
      { regex: /\bmodule\s+\w+\s+where\b/, weight: 6 },
      { regex: /\bimport\s+qualified\b/, weight: 5 },
      { regex: /\b::\s*\[?\w+(\s*->\s*\w+)*\]?/, weight: 3 },
      { regex: /\bdo\b/, weight: 1 },
      { regex: /\bputStrLn\b/, weight: 6 },
      { regex: /\bwhere\b/, weight: 1 },
      { regex: /\bdata\s+\w+\s*=/, weight: 4 },
    ],
  },
  {
    name: 'SQL',
    patterns: [
      { regex: /\bSELECT\s+/i, weight: 3 },
      { regex: /\bFROM\s+\w+/i, weight: 3 },
      { regex: /\bWHERE\s+/i, weight: 2 },
      { regex: /\bINSERT\s+INTO\b/i, weight: 4 },
      { regex: /\bCREATE\s+TABLE\b/i, weight: 5 },
      { regex: /\bALTER\s+TABLE\b/i, weight: 5 },
      { regex: /\bJOIN\s+\w+/i, weight: 3 },
      { regex: /\bGROUP\s+BY\b/i, weight: 3 },
    ],
  },
  {
    name: 'HTML',
    patterns: [
      { regex: /<!DOCTYPE\s+html>/i, weight: 8 },
      { regex: /<html[\s>]/i, weight: 5 },
      { regex: /<head[\s>]/i, weight: 3 },
      { regex: /<body[\s>]/i, weight: 3 },
      { regex: /<div[\s>]/i, weight: 2 },
      { regex: /<\/\w+>/, weight: 2 },
    ],
  },
  {
    name: 'CSS',
    patterns: [
      { regex: /\{\s*[\w-]+\s*:/, weight: 3 },
      { regex: /\b(margin|padding|display|color|background)\s*:/, weight: 3 },
      { regex: /@media\s*\(/, weight: 5 },
      { regex: /@import\s+/, weight: 3 },
      { regex: /\.([\w-]+)\s*\{/, weight: 2 },
      { regex: /#([\w-]+)\s*\{/, weight: 2 },
    ],
  },
  {
    name: 'Bash',
    patterns: [
      { regex: /^#!/, weight: 5 },
      { regex: /\becho\s+/, weight: 3 },
      { regex: /\bif\s+\[\s*/, weight: 4 },
      { regex: /\bfi\b/, weight: 4 },
      { regex: /\bdone\b/, weight: 2 },
      { regex: /\besac\b/, weight: 6 },
      { regex: /\$\{\w+\}/, weight: 3 },
      { regex: /\bgrep\b|\bawk\b|\bsed\b/, weight: 4 },
    ],
  },
  {
    name: 'PowerShell',
    patterns: [
      { regex: /\$\w+\s*=/, weight: 2 },
      { regex: /\bWrite-Host\b/i, weight: 6 },
      { regex: /\bGet-\w+\b/, weight: 5 },
      { regex: /\bSet-\w+\b/, weight: 5 },
      { regex: /\bparam\s*\(/, weight: 4 },
      { regex: /\bforeach\s*\(\s*\$/, weight: 3 },
      { regex: /\[string\]|\[int\]|\[bool\]/, weight: 4 },
    ],
  },
  {
    name: 'MATLAB',
    patterns: [
      { regex: /\bdisp\s*\(/, weight: 4 },
      { regex: /\bfunction\s+\[?\w+\]?\s*=\s*\w+/, weight: 6 },
      { regex: /\bfprintf\s*\(/, weight: 4 },
      { regex: /\bend\b/, weight: 1 },
      { regex: /\bplot\s*\(/, weight: 3 },
      { regex: /\blinspace\s*\(/, weight: 5 },
      { regex: /%[^%]/, weight: 1 },
    ],
  },
  {
    name: 'Assembly',
    patterns: [
      { regex: /\bsection\s+\.\w+/i, weight: 6 },
      { regex: /\b(mov|push|pop|jmp|call|ret)\b/i, weight: 4 },
      { regex: /\b(eax|ebx|ecx|edx|rax|rbx)\b/i, weight: 5 },
      { regex: /\bglobal\s+_?\w+/, weight: 5 },
      { regex: /\bdb\b|\bdw\b|\bdd\b/i, weight: 3 },
    ],
  },
];

/**
 * Detect the most likely language of a code snippet.
 *
 * @param {string} code — the source code to analyze
 * @returns {{ detected: string, confidence: number, scores: Object }}
 *   - `detected`   — best-guess language name
 *   - `confidence`  — 0-100 score for the best match
 *   - `scores`      — raw scores for all languages (for debugging)
 */
function detectLanguage(code) {
  if (!code || !code.trim()) {
    return { detected: null, confidence: 0, scores: {} };
  }

  const scores = {};

  for (const lang of LANGUAGE_SIGNATURES) {
    let score = 0;
    for (const { regex, weight } of lang.patterns) {
      const matches = code.match(new RegExp(regex.source, regex.flags + (regex.flags.includes('g') ? '' : 'g')));
      if (matches) {
        score += weight * Math.min(matches.length, 5); // cap repeated matches
      }
    }
    scores[lang.name] = score;
  }

  // Find best match
  let best = null;
  let bestScore = 0;
  for (const [name, score] of Object.entries(scores)) {
    if (score > bestScore) {
      bestScore = score;
      best = name;
    }
  }

  // Normalize confidence to 0-100
  // Scores above 15 are considered high-confidence
  const confidence = Math.min(100, Math.round((bestScore / 25) * 100));

  return { detected: best, confidence, scores };
}

/**
 * Check whether code appears to match the claimed language.
 *
 * @param {string} code
 * @param {string} claimedLanguage
 * @returns {{ match: boolean, detected: string, confidence: number, message: string }}
 */
function validateLanguage(code, claimedLanguage) {
  const result = detectLanguage(code);

  if (!result.detected || result.confidence < 20) {
    // Can't confidently detect — give benefit of the doubt
    return {
      match: true,
      detected: result.detected,
      confidence: result.confidence,
      message: 'Language could not be confidently detected. Proceeding with your selection.',
    };
  }

  // Normalize names for comparison (case-insensitive, handle aliases)
  const normalize = (s) => s.toLowerCase().replace(/[^a-z0-9+#]/g, '');
  const claimed = normalize(claimedLanguage);
  const detected = normalize(result.detected);

  // Handle common aliases
  const ALIASES = {
    'cpp': 'c++', 'cplusplus': 'c++',
    'csharp': 'c#',
    'js': 'javascript', 'node': 'javascript', 'nodejs': 'javascript',
    'ts': 'typescript',
    'py': 'python', 'python3': 'python',
    'rb': 'ruby',
    'sh': 'bash', 'shell': 'bash', 'zsh': 'bash',
    'ps': 'powershell', 'ps1': 'powershell',
    'asm': 'assembly', 'nasm': 'assembly', 'x86': 'assembly',
  };

  const normClaimed  = ALIASES[claimed]  || claimed;
  const normDetected = ALIASES[detected] || detected;

  if (normClaimed === normDetected) {
    return {
      match: true,
      detected: result.detected,
      confidence: result.confidence,
      message: 'Language matches.',
    };
  }

  // C and C++ are closely related — only flag if confidence is high
  if ((normClaimed === 'c' && normDetected === 'c++') || (normClaimed === 'c++' && normDetected === 'c')) {
    if (result.confidence < 60) {
      return {
        match: true,
        detected: result.detected,
        confidence: result.confidence,
        message: 'C and C++ detected — close enough to proceed.',
      };
    }
  }

  return {
    match: false,
    detected: result.detected,
    confidence: result.confidence,
    message: `Your code looks like ${result.detected}, but you selected ${claimedLanguage}. Please verify your language selection.`,
  };
}

/**
 * Returns the full list of supported language names (sorted).
 */
function getSupportedLanguages() {
  return LANGUAGE_SIGNATURES.map((l) => l.name).sort();
}

module.exports = { detectLanguage, validateLanguage, getSupportedLanguages };
