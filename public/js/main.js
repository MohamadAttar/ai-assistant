'use strict';
$(document).ready(function () {
  var token = $('meta[name="csrf-token"]').attr('content');
  if (token) $.ajaxSetup({ headers: { 'X-CSRF-Token': token } });
  setTimeout(function () { $('.alert-dismissible').alert('close'); }, 5000);

  // ── Password Toggle (eye icon) ──────────────────────────────────────────────
  // Auto-wrap every password input with a show/hide toggle button
  $('input[type="password"]').each(function () {
    var $input = $(this);

    // Wrap input in a relative container
    $input.wrap('<div class="password-toggle-wrapper"></div>');

    // Create the toggle button and insert after the input
    var $btn = $(
      '<button type="button" class="btn-password-toggle" tabindex="-1" aria-label="Toggle password visibility">' +
        '<i class="fas fa-eye"></i>' +
      '</button>'
    );
    $input.after($btn);

    // Toggle between password and text on click
    $btn.on('click', function () {
      var isPassword = $input.attr('type') === 'password';
      $input.attr('type', isPassword ? 'text' : 'password');
      $btn.find('i').toggleClass('fa-eye fa-eye-slash');
    });
  });
});
