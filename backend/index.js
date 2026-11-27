const express = require('express');
const cors = require('cors');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '.env') });
const midtransClient = require('midtrans-client');
const db = require('./connection');
const response = require('./response');
const app = express();
// const FRONTEND = "http://127.0.0.1:3000";

app.use(express.json());
app.use(cors());
app.use(express.static(path.join(__dirname, '../frontend')));
PORT = 3000;

// Inisialisasi snap
const snap = new midtransClient.Snap({
  isProduction: false,
  serverKey: process.env.MIDTRANS_SERVER_KEY,
  clientKey: process.env.MIDTRANS_CLIENT_KEY,
});

// Endpoint membuat transaksi & mendapatkan Snap Token
app.post('/api/create-transaction', async (req, res) => {
  try {
    const { orderId, grossAmount, gameAccountName } = req.body;

    const parameter = {
      transaction_details: {
        order_id: orderId,
        gross_amount: grossAmount,
      },
      customer_details: {
        akun_game: gameAccountName,
      },
    };

    const transaction = await snap.createTransaction(parameter);
    const data = {
        token: transaction.token,
        redirect_url: transaction.redirect_url
    };
    // Kirim token atau redirect_url ke frontend
    response(200, data, "Berhasil dapat token", res)
  } catch (error) {
    response(500, '', `Terjadi Kesalahan: ${error.message}`, res)
  }
});

// Endpoint Webhook (Payment Notification URL)
app.post('/api/midtrans-notification', async (req, res) => {
  try {
    const status = await snap.transaction.notification(req.body);
    const orderId = status.order_id;
    const transactionStatus = status.transaction_status;
    const fraudStatus = status.fraud_status;

    if (transactionStatus === 'capture' || transactionStatus === 'settlement') {
      if (fraudStatus === 'accept' || !fraudStatus) {
        // TODO: Update status order di database menjadi LUNAS (PAID)
        // const sql = 'INSERT INTO '
        console.log(`Order ${orderId} berhasil dibayar.`);
      }
    } else if (
      transactionStatus === 'cancel' ||
      transactionStatus === 'deny' ||
      transactionStatus === 'expire'
    ) {
      // TODO: Update status order di database menjadi GAGAL / EXPIRED
      console.log(`Order ${orderId} tidak terbayar atau expired.`);
    } else if (transactionStatus === 'pending') {
      // TODO: Update status order di database menjadi MENUNGGU PEMBAYARAN
      console.log(`Order ${orderId} menunggu pembayaran.`);
    }

    response(200, '', "Data berhasil dikirim", res);
  } catch (error) {
    response(500, '', `Terjadi kesalahan: ${error.message}`)
  }
});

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
    console.log(`Server berjalan di hxttp://localhost:${PORT}`);
})
