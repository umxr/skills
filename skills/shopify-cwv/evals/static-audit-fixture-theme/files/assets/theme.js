$(document).on('DOMContentLoaded', function () {
  $('.hero').addClass('hero--ready');
  document.querySelectorAll('form[action*="/cart/add"]').forEach(function (form) {
    form.addEventListener('submit', function (event) {
      event.preventDefault();
      fetch('/cart/add.js', { method: 'POST', body: new FormData(form) })
        .then(function () { return fetch('/cart.js'); })
        .then(function (r) { return r.json(); })
        .then(function (cart) { document.querySelector('.cart-count').textContent = cart.item_count; });
    });
  });
});
window.addEventListener('unload', function () { navigator.sendBeacon && navigator.sendBeacon('/apps/track', 'bye'); });
