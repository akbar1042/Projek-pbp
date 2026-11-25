function rupiah(angka) {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0
  }).format(angka);
}

if (typeof module !== 'undefined' && typeof module.exports !== 'undefined') {
  module.exports = { rupiah };
}else {
  window.rupiah = rupiah;
}
