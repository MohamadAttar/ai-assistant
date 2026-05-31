/* global marked */
(function () {
  'use strict';

  if (!window.LECTURE_CONFIG) return;

  var CONFIG = window.LECTURE_CONFIG;
  var csrfToken = (document.querySelector('meta[name="csrf-token"]') || {}).content || '';

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function renderMarkdown(md) {
    try { return marked.parse(md || ''); }
    catch (e) { return '<p>' + escapeHtml(md) + '</p>'; }
  }

  function postJson(url, body) {
    var payload = Object.assign({ _csrf: csrfToken }, body);
    return fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'CSRF-Token': csrfToken },
      credentials: 'same-origin',
      body: JSON.stringify(payload),
    }).then(function (r) { return r.json(); });
  }

  // ── CHAT ────────────────────────────────────────────────────────────────────
  var chatMessages = document.getElementById('chatMessages');
  var chatForm     = document.getElementById('chatForm');
  var chatInput    = document.getElementById('chatQuestion');
  var chatClearBtn = document.getElementById('chatClearBtn');

  function timeNow() {
    var d = new Date();
    var h = d.getHours();
    var m = d.getMinutes();
    var ampm = h >= 12 ? 'PM' : 'AM';
    var h12 = h % 12 || 12;
    return h12 + ':' + (m < 10 ? '0' + m : m) + ' ' + ampm;
  }

  function appendChat(role, html) {
    var wrap = document.createElement('div');
    wrap.className = 'chat-msg chat-msg-' + role;
    var avatarIcon = role === 'user'
      ? '<i class="fas fa-user"></i>'
      : '<i class="fas fa-robot"></i>';
    wrap.innerHTML =
      '<div class="chat-avatar" style="' + (role === 'ai' ? 'background:' + CONFIG.color + ';' : '') + '">' + avatarIcon + '</div>' +
      '<div class="chat-content">' +
        '<div class="chat-bubble">' + html + '</div>' +
        '<div class="chat-time">' + timeNow() + (role === 'user' ? ' <i class="fas fa-check-double ml-1"></i>' : '') + '</div>' +
      '</div>';
    var welcome = chatMessages.querySelector('.chat-welcome');
    if (welcome) welcome.remove();
    chatMessages.appendChild(wrap);
    chatMessages.scrollTop = chatMessages.scrollHeight;
    return wrap;
  }

  function appendTyping() {
    var wrap = document.createElement('div');
    wrap.className = 'chat-msg chat-msg-ai chat-typing';
    wrap.innerHTML =
      '<div class="chat-avatar" style="background:' + CONFIG.color + ';"><i class="fas fa-robot"></i></div>' +
      '<div class="chat-content">' +
        '<div class="chat-bubble"><div class="typing-dots"><span></span><span></span><span></span></div></div>' +
        '<div class="chat-time chat-thinking-label">typing…</div>' +
      '</div>';
    chatMessages.appendChild(wrap);
    chatMessages.scrollTop = chatMessages.scrollHeight;
    return wrap;
  }

  function autosize() {
    chatInput.style.height = 'auto';
    var max = 140;
    chatInput.style.height = Math.min(chatInput.scrollHeight, max) + 'px';
  }

  function sendMessage() {
    var q = chatInput.value.trim();
    if (!q) return;
    if (!CONFIG.hasSources) {
      appendChat('ai', '<p class="text-danger mb-0"><i class="fas fa-exclamation-circle mr-1"></i>No lecture material has been uploaded yet.</p>');
      return;
    }
    appendChat('user', '<p class="mb-0">' + escapeHtml(q).replace(/\n/g, '<br>') + '</p>');
    chatInput.value = '';
    autosize();
    chatInput.disabled = true;
    var typing = appendTyping();

    postJson('/lectures/' + CONFIG.id + '/ask', { question: q })
      .then(function (data) {
        typing.remove();
        if (data && data.success) {
          appendChat('ai', data.answerHtml || renderMarkdown(data.answer));
        } else {
          appendChat('ai', '<p class="text-danger mb-0"><i class="fas fa-exclamation-circle mr-1"></i>' +
            escapeHtml((data && data.error) || 'Something went wrong.') + '</p>');
        }
      })
      .catch(function () {
        typing.remove();
        appendChat('ai', '<p class="text-danger mb-0"><i class="fas fa-exclamation-circle mr-1"></i>Network error. Please try again.</p>');
      })
      .then(function () {
        chatInput.disabled = false;
        chatInput.focus();
      });
  }

  if (chatForm) {
    chatForm.addEventListener('submit', function (e) { e.preventDefault(); sendMessage(); });

    chatInput.addEventListener('input', autosize);
    chatInput.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        sendMessage();
      }
    });

    // Suggestion chips fill the input and send
    document.querySelectorAll('.chat-suggestion').forEach(function (btn) {
      btn.addEventListener('click', function () {
        chatInput.value = btn.dataset.q || btn.textContent.trim();
        autosize();
        sendMessage();
      });
    });

    if (chatClearBtn) {
      chatClearBtn.addEventListener('click', function () {
        if (!confirm('Clear the conversation?')) return;
        chatMessages.innerHTML =
          '<div class="chat-welcome">' +
            '<div class="chat-welcome-avatar" style="background: linear-gradient(135deg,' + CONFIG.color + ',' + CONFIG.color + 'aa);">' +
              '<i class="fas fa-robot"></i>' +
            '</div>' +
            '<h5 class="mt-3 mb-1">Conversation cleared</h5>' +
            '<p class="text-muted mb-0">Ask me anything else.</p>' +
          '</div>';
      });
    }
  }

  // ── SUMMARY ─────────────────────────────────────────────────────────────────
  var summaryForm   = document.getElementById('summaryForm');
  var summaryResult = document.getElementById('summaryResult');
  var summaryTopic  = document.getElementById('summaryTopic');

  if (summaryForm) {
    summaryForm.addEventListener('submit', function (e) {
      e.preventDefault();
      if (!CONFIG.hasSources) {
        summaryResult.innerHTML = '<div class="alert alert-warning mb-0"><i class="fas fa-exclamation-circle mr-2"></i>No lecture material has been uploaded yet.</div>';
        return;
      }
      summaryResult.innerHTML =
        '<div class="text-center py-5">' +
          '<div class="lecture-spinner mb-3" style="border-top-color:' + CONFIG.color + ';"></div>' +
          '<p class="text-muted mb-0">Crafting your summary…</p>' +
        '</div>';

      postJson('/lectures/' + CONFIG.id + '/summary', { topic: summaryTopic.value.trim() })
        .then(function (data) {
          if (data && data.success) {
            summaryResult.innerHTML = '<div class="summary-content">' + (data.summaryHtml || renderMarkdown(data.summary)) + '</div>';
          } else {
            summaryResult.innerHTML = '<div class="alert alert-danger mb-0"><i class="fas fa-exclamation-circle mr-2"></i>' +
              escapeHtml((data && data.error) || 'Failed to generate summary.') + '</div>';
          }
        })
        .catch(function () {
          summaryResult.innerHTML = '<div class="alert alert-danger mb-0"><i class="fas fa-exclamation-circle mr-2"></i>Network error. Please try again.</div>';
        });
    });
  }

  // ── QUIZ ────────────────────────────────────────────────────────────────────
  var quizForm   = document.getElementById('quizForm');
  var quizResult = document.getElementById('quizResult');
  var quizCount  = document.getElementById('quizCount');

  var quizState = { questions: [], answers: [], submitted: false };

  function getOptionLetter(opt, idx) {
    var s = String(opt).trim();
    var m = s.match(/^([A-D])[\)\.\:\s\-]/i);
    if (m) return m[1].toUpperCase();
    return ['A', 'B', 'C', 'D'][idx];
  }

  function getOptionText(opt) {
    return String(opt).replace(/^[A-D][\)\.\:\s\-]+\s*/i, '').trim();
  }

  function renderQuiz() {
    var html = '';
    quizState.questions.forEach(function (q, qi) {
      html += '<div class="quiz-card" data-qi="' + qi + '">';
      html += '<div class="quiz-number">Question ' + (qi + 1) + ' / ' + quizState.questions.length + '</div>';
      html += '<h5 class="quiz-question">' + escapeHtml(q.question) + '</h5>';
      html += '<div class="quiz-options">';
      q.options.forEach(function (opt, oi) {
        var letter = getOptionLetter(opt, oi);
        var text   = getOptionText(opt);
        html += '<button type="button" class="quiz-option" data-qi="' + qi + '" data-letter="' + letter + '">' +
                '<span class="quiz-option-letter">' + letter + '</span>' +
                '<span class="quiz-option-text">' + escapeHtml(text) + '</span>' +
                '</button>';
      });
      html += '</div>';
      html += '<div class="quiz-explanation" style="display:none;"></div>';
      html += '</div>';
    });
    html += '<div id="quizScore" class="quiz-score-area"></div>';
    quizResult.innerHTML = html;

    quizResult.querySelectorAll('.quiz-option').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var qi = parseInt(btn.dataset.qi, 10);
        var letter = btn.dataset.letter;
        if (quizState.answers[qi]) return; // already answered

        quizState.answers[qi] = letter;
        var correct = quizState.questions[qi].correct;
        var card = btn.closest('.quiz-card');

        card.querySelectorAll('.quiz-option').forEach(function (b) {
          b.disabled = true;
          if (b.dataset.letter === correct) b.classList.add('correct');
          else if (b === btn) b.classList.add('wrong');
        });

        var exp = card.querySelector('.quiz-explanation');
        var isCorrect = letter === correct;
        exp.innerHTML =
          '<div class="' + (isCorrect ? 'text-success' : 'text-danger') + ' font-weight-bold mb-2">' +
            (isCorrect ? '<i class="fas fa-check-circle mr-1"></i>Correct!' : '<i class="fas fa-times-circle mr-1"></i>Incorrect. The correct answer is ' + correct + '.') +
          '</div>' +
          (quizState.questions[qi].explanation ? '<p class="mb-0 text-muted">' + escapeHtml(quizState.questions[qi].explanation) + '</p>' : '');
        exp.style.display = 'block';

        // If all answered, render the final score
        if (quizState.answers.filter(Boolean).length === quizState.questions.length) {
          renderScore();
        }
      });
    });
  }

  function renderScore() {
    var correct = 0;
    quizState.questions.forEach(function (q, i) { if (quizState.answers[i] === q.correct) correct += 1; });
    var total = quizState.questions.length;
    var pct = Math.round((correct / total) * 100);
    var msg  = pct >= 80 ? '🏆 Outstanding!' : pct >= 60 ? '🎯 Good job!' : pct >= 40 ? '💪 Keep going!' : '📚 Time to review!';
    var scoreEl = document.getElementById('quizScore');
    scoreEl.innerHTML =
      '<div class="quiz-final-score" style="background: linear-gradient(135deg,' + CONFIG.color + ',' + CONFIG.color + 'cc);">' +
        '<div class="quiz-final-emoji">' + msg + '</div>' +
        '<div class="quiz-final-number">' + correct + ' / ' + total + '</div>' +
        '<div class="quiz-final-pct">' + pct + '%</div>' +
        '<button class="btn btn-light mt-3" onclick="document.getElementById(\'quizForm\').dispatchEvent(new Event(\'submit\'))"><i class="fas fa-redo mr-2"></i>New Quiz</button>' +
      '</div>';
    scoreEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
    confettiBurst();
  }

  function confettiBurst() {
    var colors = ['#FFD700', '#FF6B6B', '#4ECDC4', '#95E1D3', '#F38181', CONFIG.color];
    for (var i = 0; i < 60; i++) {
      var c = document.createElement('span');
      c.className = 'confetti-piece';
      c.style.left = Math.random() * 100 + 'vw';
      c.style.background = colors[Math.floor(Math.random() * colors.length)];
      c.style.animationDelay = (Math.random() * 0.6) + 's';
      c.style.animationDuration = (1.5 + Math.random() * 1.5) + 's';
      document.body.appendChild(c);
      setTimeout(function (n) { return function () { n.remove(); }; }(c), 3500);
    }
  }

  if (quizForm) {
    quizForm.addEventListener('submit', function (e) {
      e.preventDefault();
      if (!CONFIG.hasSources) {
        quizResult.innerHTML = '<div class="alert alert-warning mb-0"><i class="fas fa-exclamation-circle mr-2"></i>No lecture material has been uploaded yet.</div>';
        return;
      }
      var count = parseInt(quizCount.value, 10) || 5;
      quizResult.innerHTML =
        '<div class="text-center py-5">' +
          '<div class="lecture-spinner mb-3" style="border-top-color:' + CONFIG.color + ';"></div>' +
          '<p class="text-muted mb-0">Building your quiz…</p>' +
        '</div>';

      postJson('/lectures/' + CONFIG.id + '/quiz', { count: count })
        .then(function (data) {
          if (data && data.success && Array.isArray(data.quiz) && data.quiz.length) {
            quizState = { questions: data.quiz, answers: new Array(data.quiz.length), submitted: false };
            renderQuiz();
          } else {
            quizResult.innerHTML = '<div class="alert alert-danger mb-0"><i class="fas fa-exclamation-circle mr-2"></i>' +
              escapeHtml((data && data.error) || 'Failed to generate quiz.') + '</div>';
          }
        })
        .catch(function () {
          quizResult.innerHTML = '<div class="alert alert-danger mb-0"><i class="fas fa-exclamation-circle mr-2"></i>Network error. Please try again.</div>';
        });
    });
  }
})();
