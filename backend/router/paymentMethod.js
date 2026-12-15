const router = require('express').Router();
const response = require('../utils');
const db = require('../connection');

router.get('/', async (req, res) => {
    try {
        const [metodePembayaran] = await db.execute('SELECT * FROM payment_methods')
        const hasil = [];

        for (const product of metodePembayaran) {
            hasil.push({
                id_payment_method: product.id_payment_method,
                namaMethod: product.name,
                code: product.code,
                type: product.type,
                url: product.logo_url,
                fee_flat: product.fee_flat,
                fee_percent: Number(product.fee_percent),
                min: product.min_amount,
                max: product.max_amount,
                is_active: product.is_active,
                sort_order: product.sort_order
            })
        }

        return response(200, hasil, "Payment Methods", res);
    } catch (err) {
        console.error('Payment methods error:', err.message);
        return response(500, null, "Gagal memuat metode pembayaran", res);
    }
})

module.exports = router;