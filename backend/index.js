const express = require('express');
const cors = require('cors');
const crypto = require('crypto');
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

// Inisialisasi coreApi
const coreApi = new midtransClient.CoreApi({
    isProduction: false,
    serverKey: process.env.MIDTRANS_SERVER_KEY,
    clientKey: process.env.MIDTRANS_CLIENT_KEY,
});

const invoiceNumber = () => {
    let dd = new Date().getDate();
    let mm = new Date().getMonth() + 1; //January itu 0!
    let yyyy = new Date().getFullYear();
    const randomNum = Math.floor(Math.random() * 1000);
    if (parseInt(dd) < 10) {
        dd = '0' + dd;
    }
    if (parseInt(mm) < 10) {
        mm = '0' + mm;
    }
    return `INV-${dd}${mm}${yyyy}-${randomNum}`;
}

const SUPPORTED_VA_BANKS = {
    bca_va: 'bca',
    bri_va: 'bri',
    bni_va: 'bni',
    permata_va: 'permata',
    cimb_va: 'cimb',
};

function extractMidtransPaymentDetails(midtransRes) {
    const gatewayReference = midtransRes?.transaction_id ? String(midtransRes.transaction_id).slice(0, 100) : null;

    let paymentCode = null;
    if (Array.isArray(midtransRes?.va_numbers) && midtransRes.va_numbers[0]?.va_number) {
        paymentCode = String(midtransRes.va_numbers[0].va_number).slice(0, 100);
    } else if (midtransRes?.permata_va_number) {
        paymentCode = String(midtransRes.permata_va_number).slice(0, 100);
    } else if (midtransRes?.bill_key) {
        const rawBill = midtransRes.biller_code
            ? `${midtransRes.biller_code}-${midtransRes.bill_key}`
            : String(midtransRes.bill_key);
        paymentCode = rawBill.slice(0, 100);
    } else if (midtransRes?.payment_code) {
        paymentCode = String(midtransRes.payment_code).slice(0, 100);
    }

    const actions = Array.isArray(midtransRes?.actions) ? midtransRes.actions : [];
    const preferredAction =
        actions.find((action) => action?.name === 'deeplink-redirect' && action?.url) ||
        actions.find((action) => (action?.name === 'generate-qr-code-v2' || action?.name === 'generate-qr-code') && action?.url) ||
        actions.find((action) => action?.url);
    const rawUrl = preferredAction?.url ? String(preferredAction.url) : null;
    const paymentUrl = rawUrl && rawUrl.length <= 255 ? rawUrl : null;

    return {
        gatewayReference,
        paymentCode,
        paymentUrl,
        qrString: midtransRes?.qr_string ? String(midtransRes.qr_string) : null,
        expiredAt: midtransRes?.expiry_time || null,
        paidAt: midtransRes?.settlement_time || null,
    };
}

function mapMidtransStatus(transactionStatus, fraudStatus) {
    if (transactionStatus === 'capture' || transactionStatus === 'settlement') {
        if (fraudStatus === 'accept' || !fraudStatus) {
            return { transactionStatus: 'paid', paymentStatus: 'paid' };
        }
        if (fraudStatus === 'challenge') {
            return { transactionStatus: 'pending', paymentStatus: 'unpaid' };
        }
        return { transactionStatus: 'failed', paymentStatus: 'failed' };
    }
    if (transactionStatus === 'expire') {
        return { transactionStatus: 'expired', paymentStatus: 'expired' };
    }
    if (transactionStatus === 'cancel' || transactionStatus === 'deny') {
        return { transactionStatus: 'failed', paymentStatus: 'failed' };
    }
    if (transactionStatus === 'refund' || transactionStatus === 'partial_refund') {
        return { transactionStatus: 'refunded', paymentStatus: 'refunded' };
    }
    return { transactionStatus: 'pending', paymentStatus: 'unpaid' };
}

// Endpoint membuat transaksi
app.post('/api/core-api', async (req, res) => {
    try {
        const {
            productId,
            firstName,
            email,
            phone,
            grossAmount,
            gameAccountName,
            paymentMethod,
            paymentMethodid,
            paymentMethodId,
            idUser,
            gameUserId,
            gameZoneId,
            gameNickname,
            quantity,
            promoCode,
            promoId,
        } = req.body;

        let parameter = {
            transaction_details: {
                order_id: invoiceNumber(),
                gross_amount: grossAmount,
            },
            customer_details: {
                first_name: firstName ? firstName : 'Guest',
                email: email || null,
                phone: phone || null
            },
            custom_field1: gameAccountName || null,
        };

        if (paymentMethod && SUPPORTED_VA_BANKS[paymentMethod]) {
            parameter.payment_type = 'bank_transfer';
            parameter.bank_transfer = {
                bank: SUPPORTED_VA_BANKS[paymentMethod],
            }
        } else if (paymentMethod === 'mandiri_va') {
            parameter.payment_type = 'echannel';
            parameter.echannel = {
                bill_info1: 'Payment for Game',
                bill_info2: gameAccountName || null,
            }
        } else if (paymentMethod === 'qris') {
            parameter.payment_type = 'qris';
            parameter.qris = {
                acquirer: 'gopay',
            }
        } else if (paymentMethod === 'shopeepay') {
            parameter.payment_type = 'shopeepay';
            parameter.shopeepay = {
                callback_url: `${process.env.PUBLIC_BASE_URL || 'http://localhost:3000'}/thanks.html`,
            }
        } else if (paymentMethod === 'gopay') {
            parameter.payment_type = 'gopay';
            parameter.gopay = {
                callback_url: `${process.env.PUBLIC_BASE_URL || 'http://localhost:3000'}/thanks.html`,
            }
        } else if (paymentMethod === 'ovo') {
            parameter.payment_type = 'ovo';
            parameter.ovo = phone ? { payer_phone_number: phone } : {};
        } else if (paymentMethod === 'alfamart' || paymentMethod === 'alfa') {
            parameter.payment_type = 'cstore';
            parameter.cstore = {
                store: 'alfamart',
                message: 'Payment for Game'
            };
        } else if (paymentMethod === 'indomaret') {
            parameter.payment_type = 'cstore';
            parameter.cstore = {
                store: 'indomaret',
                message: 'Payment for Game'
            };
        } else {
            return response(400, '', 'Metode pembayaran tidak didukung', res);
        };

        let userID = null;
        if (idUser !== null && idUser !== undefined && idUser !== '') {
            const parsedUserId = Number(idUser);
            if (!Number.isInteger(parsedUserId) || parsedUserId <= 0) {
                return response(400, null, 'User tidak valid', res);
            }
            const [userRows] = await db.execute(
                'SELECT id_user FROM users WHERE id_user = ? LIMIT 1',
                [parsedUserId]
            );
            if (userRows.length === 0) {
                return response(400, null, 'User tidak valid', res);
            }
            userID = userRows[0].id_user;
        }

        const parsedProductId = Number(productId);
        if (!Number.isInteger(parsedProductId) || parsedProductId <= 0) {
            return response(400, null, 'Produk tidak valid', res);
        }
        const [productRows] = await db.execute(
            `SELECT
                p.id_product,
                p.name AS product_name,
                p.price,
                pc.id_game,
                g.requires_zone_id
            FROM products p
            INNER JOIN product_categories pc ON p.id_category = pc.id_category
            INNER JOIN games g ON pc.id_game = g.id_game
            WHERE p.id_product = ? AND p.is_active = 1 AND g.is_active = 1
            LIMIT 1`,
            [parsedProductId]
        );
        if (productRows.length === 0) {
            return response(400, null, 'Produk tidak ditemukan atau tidak aktif', res);
        }
        const productRow = productRows[0];

        const resolvedPaymentMethodId = paymentMethodid ?? paymentMethodId;
        let pmRows;
        if (resolvedPaymentMethodId !== null && resolvedPaymentMethodId !== undefined && resolvedPaymentMethodId !== '') {
            const parsedPmId = Number(resolvedPaymentMethodId);
            if (!Number.isInteger(parsedPmId) || parsedPmId <= 0) {
                return response(400, null, 'Metode pembayaran tidak valid di database', res);
            }
            [pmRows] = await db.execute(
                'SELECT id_payment_method, fee_flat, fee_percent FROM payment_methods WHERE id_payment_method = ? AND is_active = 1 LIMIT 1',
                [parsedPmId]
            );
        } else {
            const dbMethodCode = paymentMethod === 'alfa' ? 'alfamart' : paymentMethod;
            [pmRows] = await db.execute(
                'SELECT id_payment_method, fee_flat, fee_percent FROM payment_methods WHERE code = ? AND is_active = 1 LIMIT 1',
                [dbMethodCode]
            );
        }
        if (pmRows.length === 0) {
            return response(400, null, 'Metode pembayaran tidak ditemukan atau tidak aktif di database', res);
        }
        const pmRow = pmRows[0];

        const cleanGameUserId = String(gameUserId ?? '').trim();
        if (!cleanGameUserId || cleanGameUserId.length > 30) {
            return response(400, null, 'gameUserId wajib diisi dan maksimal 30 karakter', res);
        }

        const cleanGameZoneId =
            gameZoneId !== undefined && gameZoneId !== null && String(gameZoneId).trim() !== ''
                ? String(gameZoneId).trim()
                : null;
        if (Number(productRow.requires_zone_id) === 1 && !cleanGameZoneId) {
            return response(400, null, 'gameZoneId wajib diisi untuk game ini', res);
        }
        if (cleanGameZoneId && cleanGameZoneId.length > 10) {
            return response(400, null, 'gameZoneId maksimal 10 karakter', res);
        }

        const cleanGameNickname = String(gameNickname ?? gameAccountName ?? '').trim().slice(0, 50) || null;
        const cleanEmail = email ? String(email).trim().slice(0, 80) : null;
        const cleanPhone = phone ? String(phone).trim().slice(0, 20) : null;

        const parsedQty = quantity === undefined || quantity === null || quantity === '' ? 1 : Number(quantity);
        if (!Number.isInteger(parsedQty) || parsedQty < 1) {
            return response(400, null, 'quantity harus berupa bilangan bulat minimal 1', res);
        }

        const unitPrice = Number(productRow.price);
        const subtotal = Number((unitPrice * parsedQty).toFixed(2));
        let discountAmount = 0;
        let promoRow = null;

        if (promoId !== null && promoId !== undefined && promoId !== '') {
            const parsedPromoId = Number(promoId);
            if (!Number.isInteger(parsedPromoId) || parsedPromoId <= 0) {
                return response(400, null, 'Promo tidak valid', res);
            }
            const [promoRows] = await db.execute(
                `SELECT id_promo, id_game, discount_type, discount_value, max_discount, min_purchase, quota, used_count
                FROM promos
                WHERE id_promo = ? AND is_active = 1 AND NOW() BETWEEN start_at AND end_at
                LIMIT 1`,
                [parsedPromoId]
            );
            if (promoRows.length === 0) {
                return response(400, null, 'Promo tidak ditemukan atau sudah tidak berlaku', res);
            }
            promoRow = promoRows[0];
        } else if (promoCode !== null && promoCode !== undefined && String(promoCode).trim() !== '') {
            const [promoRows] = await db.execute(
                `SELECT id_promo, id_game, discount_type, discount_value, max_discount, min_purchase, quota, used_count
                FROM promos
                WHERE code = ? AND is_active = 1 AND NOW() BETWEEN start_at AND end_at
                LIMIT 1`,
                [String(promoCode).trim()]
            );
            if (promoRows.length === 0) {
                return response(400, null, 'Kode promo tidak ditemukan atau sudah tidak berlaku', res);
            }
            promoRow = promoRows[0];
        }

        if (promoRow) {
            if (promoRow.id_game !== null && Number(promoRow.id_game) !== Number(productRow.id_game)) {
                return response(400, null, 'Promo tidak berlaku untuk game ini', res);
            }
            if (promoRow.quota !== null && Number(promoRow.used_count) >= Number(promoRow.quota)) {
                return response(400, null, 'Kuota promo sudah habis', res);
            }
            if (subtotal < Number(promoRow.min_purchase)) {
                return response(400, null, 'Total belanja belum memenuhi minimal pembelian promo', res);
            }

            if (promoRow.discount_type === 'percent') {
                let rawDiscount = subtotal * (Number(promoRow.discount_value) / 100);
                if (promoRow.max_discount !== null) {
                    rawDiscount = Math.min(rawDiscount, Number(promoRow.max_discount));
                }
                discountAmount = Number(Math.min(rawDiscount, subtotal).toFixed(2));
            } else {
                discountAmount = Number(Math.min(Number(promoRow.discount_value), subtotal).toFixed(2));
            }
        }

        const afterDiscount = Math.max(0, Number((subtotal - discountAmount).toFixed(2)));
        const feeAmount = Number(
            ((Number(pmRow.fee_flat) || 0) + afterDiscount * (Number(pmRow.fee_percent) || 0)).toFixed(2)
        );
        const totalAmount = Number((afterDiscount + feeAmount).toFixed(2));

        parameter.transaction_details.gross_amount = Math.round(totalAmount);
        parameter.customer_details = {
            first_name: firstName || cleanGameNickname || 'Guest',
            ...(cleanEmail ? { email: cleanEmail } : {}),
            ...(cleanPhone ? { phone: cleanPhone } : {}),
        };
        parameter.custom_field1 = cleanGameNickname || cleanGameUserId || null;
        if (parameter.echannel) {
            parameter.echannel.bill_info2 = cleanGameNickname || cleanGameUserId || 'Top Up';
        }

        const transaction = await coreApi.charge(parameter);
        const initialStatus = mapMidtransStatus(transaction.transaction_status, transaction.fraud_status);
        const paymentDetails = extractMidtransPaymentDetails(transaction);

        const conn = await db.getConnection();
        try {
            await conn.beginTransaction();

            const sqlTrx = `INSERT INTO transactions (
                invoice_number, id_user, id_product, id_payment_method, id_promo,
                game_user_id, game_zone_id, game_nickname,
                customer_email, customer_phone, product_name,
                quantity, unit_price, discount_amount, fee_amount, total_amount, status
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;
            const trxValues = [
                transaction.order_id,
                userID,
                productRow.id_product,
                pmRow.id_payment_method,
                promoRow ? promoRow.id_promo : null,
                cleanGameUserId,
                cleanGameZoneId,
                cleanGameNickname,
                cleanEmail,
                cleanPhone,
                productRow.product_name,
                parsedQty,
                unitPrice,
                discountAmount,
                feeAmount,
                totalAmount,
                initialStatus.transactionStatus,
            ];

            const [trxResult] = await conn.execute(sqlTrx, trxValues);

            const sqlPayment = `INSERT INTO payments (
                id_transaction, gateway, gateway_reference,
                payment_code, payment_url, qr_string,
                amount, status, expired_at, paid_at, raw_response
            ) VALUES (?, 'midtrans', ?, ?, ?, ?, ?, ?, ?, ?, ?)`;
            const paymentValues = [
                trxResult.insertId,
                paymentDetails.gatewayReference,
                paymentDetails.paymentCode,
                paymentDetails.paymentUrl,
                paymentDetails.qrString,
                Number(transaction.gross_amount ?? totalAmount),
                initialStatus.paymentStatus,
                paymentDetails.expiredAt,
                initialStatus.paymentStatus === 'paid' ? (paymentDetails.paidAt || new Date()) : null,
                JSON.stringify(transaction),
            ];

            await conn.execute(sqlPayment, paymentValues);

            if (promoRow) {
                const [promoUpdate] = await conn.execute(
                    `UPDATE promos
                    SET used_count = used_count + 1
                    WHERE id_promo = ? AND (quota IS NULL OR used_count < quota)`,
                    [promoRow.id_promo]
                );
                if (promoUpdate.affectedRows === 0) {
                    throw new Error('Kuota promo sudah habis');
                }
            }

            await conn.commit();
        } catch (dbErr) {
            await conn.rollback();
            throw dbErr;
        } finally {
            conn.release();
        }

        response(200, transaction, "Mengirim data transaksi", res)
    } catch (error) {
        response(500, null, `Terjadi Kesalahan: ${error.message}`, res)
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
            products.id_product,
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
                id_product: product.id_product,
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

// Endpoint Webhook (Payment Notification URL)
app.get('/api/:invoiceNumber', async (req, res) => {
    try {
        const status = await coreApi.transaction.status(req.params.invoiceNumber);

        const orderId = status.order_id;
        const transactionStatus = status.transaction_status;
        const fraudStatus = status.fraud_status;
        const mapped = mapMidtransStatus(transactionStatus, fraudStatus);
        const paymentDetails = extractMidtransPaymentDetails(status);

        const conn = await db.getConnection();
        try {
            await conn.beginTransaction();

            const [trxRows] = await conn.execute(
                'SELECT id_transaction, status, total_amount FROM transactions WHERE invoice_number = ? LIMIT 1 FOR UPDATE',
                [orderId || req.params.invoiceNumber]
            );

            if (trxRows.length > 0) {
                const trxRow = trxRows[0];
                let nextTrxStatus = mapped.transactionStatus;
                if (mapped.transactionStatus === 'refunded') {
                    nextTrxStatus = 'refunded';
                } else if (['processing', 'success', 'refunded'].includes(trxRow.status)) {
                    nextTrxStatus = trxRow.status;
                } else if (trxRow.status === 'paid' && mapped.transactionStatus === 'pending') {
                    nextTrxStatus = 'paid';
                }

                if (nextTrxStatus !== trxRow.status) {
                    await conn.execute(
                        'UPDATE transactions SET status = ? WHERE id_transaction = ?',
                        [nextTrxStatus, trxRow.id_transaction]
                    );
                }

                const paidAtValue = mapped.paymentStatus === 'paid' ? paymentDetails.paidAt : null;
                const [payUpdateResult] = await conn.execute(
                    `UPDATE payments
                    SET
                        gateway_reference = COALESCE(?, gateway_reference),
                        payment_code = COALESCE(?, payment_code),
                        payment_url = COALESCE(?, payment_url),
                        qr_string = COALESCE(?, qr_string),
                        status = CASE
                            WHEN status = 'refunded' THEN status
                            WHEN status = 'paid' AND ? = 'unpaid' THEN status
                            ELSE ?
                        END,
                        expired_at = COALESCE(?, expired_at),
                        paid_at = CASE
                            WHEN ? = 'paid' THEN COALESCE(paid_at, ?, NOW())
                            ELSE paid_at
                        END,
                        raw_response = ?
                    WHERE id_transaction = ?`,
                    [
                        paymentDetails.gatewayReference,
                        paymentDetails.paymentCode,
                        paymentDetails.paymentUrl,
                        paymentDetails.qrString,
                        mapped.paymentStatus,
                        mapped.paymentStatus,
                        paymentDetails.expiredAt,
                        mapped.paymentStatus,
                        paidAtValue,
                        JSON.stringify(status),
                        trxRow.id_transaction,
                    ]
                );

                if (payUpdateResult.affectedRows === 0) {
                    await conn.execute(
                        `INSERT INTO payments (
                            id_transaction, gateway, gateway_reference,
                            payment_code, payment_url, qr_string,
                            amount, status, expired_at, paid_at, raw_response
                        ) VALUES (?, 'midtrans', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                        [
                            trxRow.id_transaction,
                            paymentDetails.gatewayReference,
                            paymentDetails.paymentCode,
                            paymentDetails.paymentUrl,
                            paymentDetails.qrString,
                            Number(status.gross_amount ?? trxRow.total_amount),
                            mapped.paymentStatus,
                            paymentDetails.expiredAt,
                            mapped.paymentStatus === 'paid' ? (paymentDetails.paidAt || new Date()) : null,
                            JSON.stringify(status),
                        ]
                    );
                }
            }

            await conn.commit();
        } catch (dbErr) {
            await conn.rollback();
            throw dbErr;
        } finally {
            conn.release();
        }

        if (transactionStatus === 'capture' || transactionStatus === 'settlement') {
            if (fraudStatus === 'accept' || !fraudStatus) {
                console.log(`Order ${orderId} berhasil dibayar.`);
            }
        } else if (
            transactionStatus === 'cancel' ||
            transactionStatus === 'deny' ||
            transactionStatus === 'expire'
        ) {
            console.log(`Order ${orderId} tidak terbayar atau expired.`);
        } else if (transactionStatus === 'pending') {
            console.log(`Order ${orderId} menunggu pembayaran.`);
        }

        response(200, status, "Data berhasil dikirim", res);
    } catch (error) {
        response(500, null, `Terjadi kesalahan: ${error.message}`, res)
    }
});

app.listen(PORT, () => {
    console.log(`Server berjalan di hxttp://localhost:${PORT}`);
})
