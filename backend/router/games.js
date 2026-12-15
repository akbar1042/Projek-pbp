const router = require('express').Router();
const response = require('../utils');
const db = require('../connection');
const { createRateLimiter } = require('../middleware');

const cekAkunLimiter = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    max: 30,
    message: 'Terlalu banyak permintaan cek akun, coba lagi nanti',
});

const cekPromoLimiter = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    max: 30,
    message: 'Terlalu banyak permintaan cek promo, coba lagi nanti',
});

router.get('/', async (req, res) => {
    try {
        const [fields] = await db.execute('SELECT id_game, name, publisher, slug, thumbnail_url FROM games WHERE is_active = 1');

        return response(200, fields, "Tabel games", res);
    } catch (err) {
        console.error('Get games error:', err.message);
        return response(500, null, "Gagal memuat daftar game", res);
    }
});

router.get('/cek-akun', cekAkunLimiter, async (req, res) => {
    try {
        const { code, id, zone } = req.query;

        if (!code || !id) {
            return response(400, { success: false }, 'Parameter code dan id wajib diisi', res);
        }

        const cleanCode = String(code).trim();
        const [validGameRows] = await db.execute(
            'SELECT api_code FROM games WHERE api_code = ? AND is_active = 1 LIMIT 1',
            [cleanCode]
        );
        if (validGameRows.length === 0) {
            return response(400, { success: false }, 'Kode game tidak valid atau tidak aktif', res);
        }

        const params = new URLSearchParams({
            id: String(id).trim(),
        });

        if (zone && String(zone).trim() !== '') {
            const cleanZone = String(zone).trim();
            params.set('zone', cleanZone);
            params.set('server', cleanZone);
        }

        const apiUrl = `https://api.isan.eu.org/nickname/${encodeURIComponent(validGameRows[0].api_code)}?${params.toString()}`;
        const apiRes = await fetch(apiUrl, {
            headers: {
                Accept: 'application/json',
                'User-Agent': 'Mozilla/5.0',
            },
            signal: AbortSignal.timeout(5000),
        });

        const rawText = await apiRes.text();
        let data;
        try {
            data = JSON.parse(rawText);
        } catch {
            return response(502, { success: false }, 'Respons dari server validasi akun tidak valid', res);
        }

        if (data && data.success && data.name) {
            return response(200, {
                success: true,
                name: data.name,
                game: data.game || null,
            }, 'Akun ditemukan', res);
        }

        return response(200, {
            success: false,
            message: data?.message || 'Akun tidak ditemukan',
        }, 'Akun tidak ditemukan', res);
    } catch (err) {
        console.error('Cek akun error:', err.message);
        if (err.name === 'TimeoutError' || err.name === 'AbortError') {
            return response(504, { success: false }, 'Server validasi akun sedang lambat, silakan coba lagi', res);
        }
        return response(500, { success: false }, 'Gagal memvalidasi akun game', res);
    }
});

router.get('/cek-promo', cekPromoLimiter, async (req, res) => {
    try {
        const { code, gameId, subtotal } = req.query;
        const cleanCode = code !== undefined && code !== null ? String(code).trim() : '';

        if (!cleanCode) {
            return response(400, null, 'Kode promo wajib diisi', res);
        }

        const [promoRows] = await db.execute(
            `SELECT id_promo, id_game, code, description, discount_type, discount_value, max_discount, min_purchase, quota, used_count
            FROM promos
            WHERE code = ? AND is_active = 1 AND NOW() BETWEEN start_at AND end_at
            LIMIT 1`,
            [cleanCode]
        );

        if (promoRows.length === 0) {
            return response(404, null, 'Kode promo tidak ditemukan atau sudah tidak berlaku', res);
        }

        const promo = promoRows[0];

        if (promo.id_game !== null && gameId && Number(promo.id_game) !== Number(gameId)) {
            return response(400, null, 'Promo tidak berlaku untuk game ini', res);
        }

        if (promo.quota !== null && Number(promo.used_count) >= Number(promo.quota)) {
            return response(400, null, 'Kuota promo sudah habis', res);
        }

        const parsedSubtotal = subtotal !== undefined && subtotal !== '' ? Number(subtotal) : null;
        if (parsedSubtotal !== null && Number.isFinite(parsedSubtotal) && parsedSubtotal < Number(promo.min_purchase)) {
            return response(400, null, 'Total belanja belum memenuhi minimal pembelian promo', res);
        }

        let discountAmount = 0;
        if (parsedSubtotal !== null && Number.isFinite(parsedSubtotal) && parsedSubtotal > 0) {
            if (promo.discount_type === 'percent') {
                let rawDiscount = parsedSubtotal * (Number(promo.discount_value) / 100);
                if (promo.max_discount !== null) {
                    rawDiscount = Math.min(rawDiscount, Number(promo.max_discount));
                }
                discountAmount = Number(Math.min(rawDiscount, parsedSubtotal).toFixed(2));
            } else {
                discountAmount = Number(Math.min(Number(promo.discount_value), parsedSubtotal).toFixed(2));
            }
        }

        return response(200, {
            id_promo: promo.id_promo,
            id_game: promo.id_game,
            code: promo.code,
            description: promo.description,
            discount_type: promo.discount_type,
            discount_value: Number(promo.discount_value),
            max_discount: promo.max_discount !== null ? Number(promo.max_discount) : null,
            min_purchase: Number(promo.min_purchase),
            discount_amount: discountAmount,
        }, 'Promo valid', res);
    } catch (err) {
        console.error('Cek promo error:', err.message);
        return response(500, null, 'Gagal memeriksa kode promo', res);
    }
});

router.get('/:id', async (req, res) => {
    try {
        const gameId = Number(req.params.id);
        if (!Number.isInteger(gameId) || gameId <= 0) {
            return response(400, null, 'ID game tidak valid', res);
        }

        const [judul] = await db.execute(`
            SELECT 
            name, 
            publisher, 
            thumbnail_url,
            user_id_label,
            requires_zone_id,
            api_code
            FROM games 
            WHERE is_active = 1
            AND id_game = ?`, [gameId]
        );

        if (judul.length === 0) {
            return response(404, null, 'Game tidak ditemukan', res);
        }

        const [kategori] = await db.execute(`
            SELECT 
                p.id_product,
                pc.id_game,
                pc.id_category,
                pc.name AS nama_kategori, 
                g.id_game, 
                g.name AS nama_game,  
                g.thumbnail_url,
                p.id_category,
                p.name AS nama_produk,
                p.sku_code,
                p.base_amount,
                p.bonus_amount,
                p.price,
                p.sort_order,
                p.image_url,
                p.is_active AS isAktifproduk
            FROM product_categories pc
            INNER JOIN games g
            ON pc.id_game = g.id_game 
            INNER JOIN products p
            ON pc.id_category = p.id_category
            WHERE g.id_game = ? AND p.is_active = 1
            ORDER BY pc.sort_order ASC, p.sort_order ASC`, [gameId]
        );

        const hasil = [judul[0]];

        for (const product of kategori) {
            hasil.push({
                id_product: product.id_product,
                kategori: product.nama_kategori,
                nama_produk: product.nama_produk,
                sku_code: product.sku_code,
                base_amount: product.base_amount,
                bonus_amount: product.bonus_amount,
                harga: product.price,
                url: product.image_url,
            });
        }

        return response(200, hasil, "Products", res);
    } catch (err) {
        console.error('Get game detail error:', err.message);
        return response(500, null, "Gagal memuat detail game", res);
    }
});

module.exports = router;
