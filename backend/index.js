const express = require('express');
const cors = require('cors');
const path = require('path');
const db = require('./connection');
const response = require('./response');
const app = express();
// const FRONTEND = "http://127.0.0.1:3000";

app.use(express.json());
app.use(cors());
app.use(express.static(path.join(__dirname, '../frontend')));
PORT = 3000;

// fetch ke sini buat ambil daftar game pada db
app.get('/api/games', async (req, res) => {
    try {
        const [fields] = await db.execute('SELECT name, publisher, slug, thumbnail_url FROM games WHERE is_active = 1');

        response(201, fields, "Tabel games", res);
    } catch (err) {
        response(500, '', err.message, res);
    }
})

// membersihkan url 
app.get('/games/:slug', (req, res) => {
    res.sendFile(path.join(__dirname, '../frontend/games.html'))
});

// fetch ke sini untuk mengambil produk game berdasarkan url params slug
app.get('/api/games/:slug', async (req, res) => {
    try {
        const { slug } = req.params;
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
                                            AND slug = ?`, [slug]
        );

        const [kategori] = await db.execute(`
                                            SELECT 
                                            	product_categories.id_game,
                                                product_categories.id_category,
                                            	product_categories.name AS nama_kategori, 
                                            	games.id_game, 
                                                games.name AS nama_game,  
                                            	games.thumbnail_url,
                                                products.id_category,
                                                products.name AS nama_produk,
                                                products.sku_code,
                                                products.base_amount,
                                                products.bonus_amount,
                                                products.price,
                                                products.sort_order,
                                                products.image_url,
                                                products.is_active AS isAktifproduk
                                            FROM product_categories
                                            INNER JOIN games
                                            	ON product_categories.id_game = games.id_game 
                                            INNER JOIN products
                                            	on product_categories.id_category = products.id_category
                                            WHERE games.slug = ? AND products.is_active = 1
                                            ORDER BY product_categories.sort_order DESC, products.sort_order ASC`, [slug]
        );

        const hasil = []

        for (const product of judul) {
            hasil.push(product)
        }


        if (kategori.length === 0) {
            return response(404, '', 'Game atau kategori tidak ditemukan', res);
        }

        for (const product of kategori) {
            hasil.push({
                kategori: product.nama_kategori,
                nama_produk: product.nama_produk,
                sku_code: product.sku_code,
                base_amount: product.base_amount,
                bonus_amount: product.bonus_amount,
                harga: product.price,
                url: product.image_url
            })
        }

        response(200, hasil, "Products", res);

    } catch (err) {
        response(500, '', err.message, res);
    }
})

app.get('/api/paymentMethod', async (req, res) => {
    try {
        const [metodePembayaran] = await db.execute('SELECT * FROM payment_methods')
        const hasil = [];

        for (const product of metodePembayaran) {
            hasil.push({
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

        response(200, hasil, "Payment Methods", res);
    } catch (err) {
        response(500, '', err.message, res);
    }
})

// Proxy endpoint untuk cek nickname akun game ke api.isan.eu.org (menghindari blokir CORS dari browser)
app.get('/api/cek-akun', async (req, res) => {
    try {
        const { code, id, zone } = req.query;

        if (!code || !id) {
            return response(400, { success: false }, 'Parameter code dan id wajib diisi', res);
        }

        const params = new URLSearchParams({
            id: String(id).trim(),
        });

        if (zone && String(zone).trim() !== '') {
            const cleanZone = String(zone).trim();
            params.set('zone', cleanZone);
            params.set('server', cleanZone);
        }

        const apiUrl = `https://api.isan.eu.org/nickname/${encodeURIComponent(String(code).trim())}?${params.toString()}`;
        const apiRes = await fetch(apiUrl, {
            headers: {
                Accept: 'application/json',
                'User-Agent': 'Mozilla/5.0',
            },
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
        response(500, { success: false }, err.message, res);
    }
});

app.listen(PORT, () => {
    console.log(`Server berjalan di http://localhost:${PORT}`);
})
