const crypto = require('crypto');
const router = require('express').Router();
const response = require('../utils');
const db = require('../connection');
const midtransClient = require('midtrans-client');
const { optionalAuth, checkOrigin, createRateLimiter } = require('../middleware');

const coreApi = new midtransClient.CoreApi({
    isProduction: process.env.MIDTRANS_IS_PRODUCTION === 'true',
    serverKey: process.env.MIDTRANS_SERVER_KEY,
    clientKey: process.env.MIDTRANS_CLIENT_KEY,
});

const orderRateLimiter = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    max: 15,
    message: 'Terlalu banyak permintaan transaksi, coba lagi nanti',
});

const statusRateLimiter = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    max: 40,
    message: 'Terlalu banyak permintaan cek status, coba lagi nanti',
});

const invoiceNumber = () => {
    const now = new Date();
    const yyyy = now.getFullYear();
    const mm = String(now.getMonth() + 1).padStart(2, '0');
    const dd = String(now.getDate()).padStart(2, '0');
    const randHex = crypto.randomBytes(4).toString('hex').toUpperCase();
    return `INV-${yyyy}${mm}${dd}-${randHex}`;
};

function getSigningSecret() {
    return (
        process.env.INVOICE_SIGNING_SECRET ||
        process.env.ACCESS_TOKEN ||
        process.env.MIDTRANS_SERVER_KEY ||
        'dev-fallback'
    );
}

function createStatusToken(orderId) {
    return crypto
        .createHmac('sha256', getSigningSecret())
        .update(String(orderId))
        .digest('hex')
        .slice(0, 32);
}

function verifyStatusToken(orderId, token) {
    if (typeof token !== 'string' || !token) return false;
    const expected = createStatusToken(orderId);
    const expectedBuf = Buffer.from(expected, 'utf8');
    const actualBuf = Buffer.from(token.trim(), 'utf8');
    if (expectedBuf.length !== actualBuf.length) return false;
    return crypto.timingSafeEqual(expectedBuf, actualBuf);
}

function verifyMidtransSignature(orderId, statusCode, grossAmount, signatureKey) {
    const serverKey = process.env.MIDTRANS_SERVER_KEY;
    if (!serverKey || typeof signatureKey !== 'string' || !signatureKey) {
        return false;
    }
    const raw = `${String(orderId)}${String(statusCode)}${String(grossAmount)}${String(serverKey)}`;
    const expectedHex = crypto.createHash('sha512').update(raw).digest('hex');
    const actualHex = signatureKey.trim().toLowerCase();
    if (!/^[0-9a-f]{128}$/.test(actualHex)) {
        return false;
    }
    return crypto.timingSafeEqual(Buffer.from(expectedHex, 'hex'), Buffer.from(actualHex, 'hex'));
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

function sanitizeChargeResponse(transaction, orderId) {
    return {
        order_id: transaction.order_id || orderId,
        payment_type: transaction.payment_type || null,
        transaction_status: transaction.transaction_status || 'pending',
        fraud_status: transaction.fraud_status || null,
        gross_amount: transaction.gross_amount ?? null,
        expiry_time: transaction.expiry_time || null,
        va_numbers: Array.isArray(transaction.va_numbers) ? transaction.va_numbers : null,
        permata_va_number: transaction.permata_va_number || null,
        bill_key: transaction.bill_key || null,
        biller_code: transaction.biller_code || null,
        payment_code: transaction.payment_code || null,
        store: transaction.store || null,
        actions: Array.isArray(transaction.actions) ? transaction.actions : null,
        qr_string: transaction.qr_string || null,
        status_token: createStatusToken(transaction.order_id || orderId),
    };
}

async function syncMidtransStatusToDb(orderId, midtransStatus, { verifyGrossAmount = false } = {}) {
    const transactionStatus = midtransStatus?.transaction_status;
    const fraudStatus = midtransStatus?.fraud_status;
    const mapped = mapMidtransStatus(transactionStatus, fraudStatus);
    const paymentDetails = extractMidtransPaymentDetails(midtransStatus);

    const conn = await db.getConnection();
    try {
        await conn.beginTransaction();

        const [trxRows] = await conn.execute(
            'SELECT id_transaction, id_promo, status, total_amount FROM transactions WHERE nomor_invoice = ? LIMIT 1 FOR UPDATE',
            [orderId]
        );

        if (trxRows.length === 0) {
            await conn.commit();
            return { found: false, nextTrxStatus: null, mapped };
        }

        const trxRow = trxRows[0];
        if (verifyGrossAmount) {
            const incomingAmount = Math.round(Number(midtransStatus?.gross_amount));
            const expectedAmount = Math.round(Number(trxRow.total_amount));
            if (!Number.isFinite(incomingAmount) || incomingAmount !== expectedAmount) {
                const mismatchErr = new Error('Nominal pembayaran tidak sesuai');
                mismatchErr.statusCode = 400;
                throw mismatchErr;
            }
        }

        let nextTrxStatus = mapped.transactionStatus;
        if (mapped.transactionStatus === 'refunded') {
            nextTrxStatus = 'refunded';
        } else if (['processing', 'success', 'refunded'].includes(trxRow.status)) {
            nextTrxStatus = trxRow.status;
        } else if (trxRow.status === 'paid' && mapped.transactionStatus === 'pending') {
            nextTrxStatus = 'paid';
        }

        if (
            trxRow.id_promo &&
            !['failed', 'expired'].includes(trxRow.status) &&
            ['failed', 'expired'].includes(nextTrxStatus)
        ) {
            await conn.execute(
                'UPDATE promos SET used_count = GREATEST(0, used_count - 1) WHERE id_promo = ?',
                [trxRow.id_promo]
            );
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
                JSON.stringify(midtransStatus),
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
                    Number(midtransStatus?.gross_amount ?? trxRow.total_amount),
                    mapped.paymentStatus,
                    paymentDetails.expiredAt,
                    mapped.paymentStatus === 'paid' ? (paymentDetails.paidAt || new Date()) : null,
                    JSON.stringify(midtransStatus),
                ]
            );
        }

        await conn.commit();
        return { found: true, nextTrxStatus, mapped };
    } catch (dbErr) {
        await conn.rollback();
        throw dbErr;
    } finally {
        conn.release();
    }
}

// Webhook notifikasi dari Midtrans
router.post('/notification', async (req, res) => {
    try {
        const body = req.body || {};
        const { order_id, status_code, gross_amount, signature_key } = body;

        if (!order_id || !status_code || gross_amount === undefined || gross_amount === null || !signature_key) {
            return response(400, null, 'Payload notifikasi tidak lengkap', res);
        }

        if (!verifyMidtransSignature(order_id, status_code, gross_amount, signature_key)) {
            return response(403, null, 'Signature notifikasi tidak valid', res);
        }

        const syncResult = await syncMidtransStatusToDb(String(order_id), body, {
            verifyGrossAmount: true,
        });

        if (syncResult.found) {
            console.log(`Webhook Midtrans: ${order_id} -> ${syncResult.nextTrxStatus}`);
        } else {
            console.log(`Webhook Midtrans: ${order_id} tidak ditemukan di DB (diabaikan)`);
        }

        return response(200, { order_id: String(order_id), status: syncResult.nextTrxStatus }, 'Notifikasi diterima', res);
    } catch (error) {
        if (error.statusCode === 400) {
            return response(400, null, error.message, res);
        }
        console.error('Midtrans notification error:', error.message);
        return response(500, null, 'Gagal memproses notifikasi pembayaran', res);
    }
});

// Endpoint membuat transaksi
router.post('/', checkOrigin, orderRateLimiter, optionalAuth, async (req, res) => {
    try {
        const {
            productId,
            firstName,
            email,
            phone,
            gameAccountName,
            paymentMethod,
            paymentMethodid,
            paymentMethodId,
            gameUserId,
            gameZoneId,
            gameNickname,
            quantity,
            promoCode,
            promoId,
        } = req.body || {};

        let parameter = {
            transaction_details: {
                order_id: null,
                gross_amount: 0,
            },
            customer_details: {
                first_name: firstName ? String(firstName).trim().slice(0, 50) : 'Guest',
                email: null,
                phone: null,
            },
            custom_field1: null,
        };

        if (paymentMethod && SUPPORTED_VA_BANKS[paymentMethod]) {
            parameter.payment_type = 'bank_transfer';
            parameter.bank_transfer = {
                bank: SUPPORTED_VA_BANKS[paymentMethod],
            };
        } else if (paymentMethod === 'mandiri_va') {
            parameter.payment_type = 'echannel';
            parameter.echannel = {
                bill_info1: 'Payment for Game',
                bill_info2: gameAccountName ? String(gameAccountName).trim().slice(0, 50) : 'Top Up',
            };
        } else if (paymentMethod === 'qris') {
            parameter.payment_type = 'qris';
            parameter.qris = {
                acquirer: 'gopay',
            };
        } else if (paymentMethod === 'shopeepay') {
            parameter.payment_type = 'shopeepay';
            parameter.shopeepay = {
                callback_url: `${process.env.PUBLIC_BASE_URL || 'http://localhost:3000'}/thanks.html`,
            };
        } else if (paymentMethod === 'gopay') {
            parameter.payment_type = 'gopay';
            parameter.gopay = {
                callback_url: `${process.env.PUBLIC_BASE_URL || 'http://localhost:3000'}/thanks.html`,
            };
        } else if (paymentMethod === 'ovo') {
            parameter.payment_type = 'ovo';
            parameter.ovo = phone ? { payer_phone_number: String(phone).trim().slice(0, 20) } : {};
        } else if (paymentMethod === 'alfamart' || paymentMethod === 'alfa') {
            parameter.payment_type = 'cstore';
            parameter.cstore = {
                store: 'alfamart',
                message: 'Payment for Game',
            };
        } else if (paymentMethod === 'indomaret') {
            parameter.payment_type = 'cstore';
            parameter.cstore = {
                store: 'indomaret',
                message: 'Payment for Game',
            };
        } else {
            return response(400, null, 'Metode pembayaran tidak didukung', res);
        }

        let userID = null;
        let userAccount = null;
        if (req.user?.id_user) {
            const [userRows] = await db.execute(
                'SELECT id_user, email, no_hp AS phone, username FROM users WHERE id_user = ? LIMIT 1',
                [req.user.id_user]
            );
            if (userRows.length > 0) {
                userID = userRows[0].id_user;
                userAccount = userRows[0];
            }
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

        const expectedMethodCode = paymentMethod === 'alfa' ? 'alfamart' : paymentMethod;
        const resolvedPaymentMethodId = paymentMethodid ?? paymentMethodId;
        let pmRows;
        if (resolvedPaymentMethodId !== null && resolvedPaymentMethodId !== undefined && resolvedPaymentMethodId !== '') {
            const parsedPmId = Number(resolvedPaymentMethodId);
            if (!Number.isInteger(parsedPmId) || parsedPmId <= 0) {
                return response(400, null, 'Metode pembayaran tidak valid di database', res);
            }
            [pmRows] = await db.execute(
                'SELECT id_payment_method, code, fee_flat, fee_percent, min_amount, max_amount FROM payment_methods WHERE id_payment_method = ? AND is_active = 1 LIMIT 1',
                [parsedPmId]
            );
        } else {
            [pmRows] = await db.execute(
                'SELECT id_payment_method, code, fee_flat, fee_percent, min_amount, max_amount FROM payment_methods WHERE code = ? AND is_active = 1 LIMIT 1',
                [expectedMethodCode]
            );
        }
        if (pmRows.length === 0) {
            return response(400, null, 'Metode pembayaran tidak ditemukan atau tidak aktif di database', res);
        }
        const pmRow = pmRows[0];
        if (pmRow.code !== expectedMethodCode) {
            return response(400, null, 'Metode pembayaran tidak cocok dengan pilihan', res);
        }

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
        const resolvedEmail = email || userAccount?.email || null;
        const resolvedPhone = phone || userAccount?.phone || null;
        const cleanEmail = resolvedEmail ? String(resolvedEmail).trim().slice(0, 80) : null;
        const cleanPhone = resolvedPhone ? String(resolvedPhone).trim().slice(0, 20) : null;

        const parsedQty = quantity === undefined || quantity === null || quantity === '' ? 1 : Number(quantity);
        if (!Number.isInteger(parsedQty) || parsedQty < 1 || parsedQty > 100) {
            return response(400, null, 'quantity harus berupa bilangan bulat antara 1 dan 100', res);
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
        const totalAmount = Math.round(afterDiscount + feeAmount);

        if (!Number.isFinite(totalAmount) || totalAmount < 1) {
            return response(400, null, 'Total pembayaran tidak valid', res);
        }

        const minAmount = Number(pmRow.min_amount || 0);
        const maxAmount = pmRow.max_amount !== null ? Number(pmRow.max_amount) : null;
        if (totalAmount < minAmount) {
            return response(400, null, `Total pembayaran minimal untuk metode ini adalah Rp${minAmount.toLocaleString('id-ID')}`, res);
        }
        if (maxAmount !== null && totalAmount > maxAmount) {
            return response(400, null, `Total pembayaran maksimal untuk metode ini adalah Rp${maxAmount.toLocaleString('id-ID')}`, res);
        }

        const orderId = invoiceNumber();
        parameter.transaction_details.order_id = orderId;
        parameter.transaction_details.gross_amount = totalAmount;
        parameter.customer_details = {
            first_name: (firstName ? String(firstName).trim() : null) || cleanGameNickname || 'Guest',
            ...(cleanEmail ? { email: cleanEmail } : {}),
            ...(cleanPhone ? { phone: cleanPhone } : {}),
        };
        parameter.custom_field1 = cleanGameNickname || cleanGameUserId || null;
        if (parameter.echannel) {
            parameter.echannel.bill_info2 = cleanGameNickname || cleanGameUserId || 'Top Up';
        }

        // Reservasi kuota promo & simpan transaksi pending di DB terlebih dahulu
        let insertedTrxId;
        const conn = await db.getConnection();
        try {
            await conn.beginTransaction();

            if (promoRow) {
                const [promoUpdate] = await conn.execute(
                    `UPDATE promos
                    SET used_count = used_count + 1
                    WHERE id_promo = ? AND (quota IS NULL OR used_count < quota)`,
                    [promoRow.id_promo]
                );
                if (promoUpdate.affectedRows === 0) {
                    await conn.rollback();
                    return response(400, null, 'Kuota promo sudah habis', res);
                }
            }

            const sqlTrx = `INSERT INTO transactions (
                nomor_invoice, id_user, id_product, id_payment_method, id_promo,
                game_user_id, game_zone_id, game_nickname,
                customer_email, customer_phone, product_name,
                quantity, unit_price, discount_amount, fee_amount, total_amount, status
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending')`;
            const trxValues = [
                orderId,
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
            ];

            const [trxResult] = await conn.execute(sqlTrx, trxValues);
            insertedTrxId = trxResult.insertId;

            await conn.commit();
        } catch (dbErr) {
            await conn.rollback();
            throw dbErr;
        } finally {
            conn.release();
        }

        // Charge ke Midtrans
        let transaction;
        try {
            transaction = await coreApi.charge(parameter);
        } catch (chargeErr) {
            console.error('Midtrans charge error:', chargeErr.message);
            const compConn = await db.getConnection();
            try {
                await compConn.beginTransaction();
                await compConn.execute(
                    "UPDATE transactions SET status = 'failed' WHERE id_transaction = ?",
                    [insertedTrxId]
                );
                if (promoRow) {
                    await compConn.execute(
                        'UPDATE promos SET used_count = GREATEST(0, used_count - 1) WHERE id_promo = ?',
                        [promoRow.id_promo]
                    );
                }
                await compConn.commit();
            } catch (compErr) {
                await compConn.rollback();
                console.error('Midtrans compensating rollback error:', compErr.message);
            } finally {
                compConn.release();
            }
            return response(502, null, 'Gagal memproses pembayaran ke gateway. Silakan coba lagi.', res);
        }

        // Simpan detail payment dari Midtrans
        const initialStatus = mapMidtransStatus(transaction.transaction_status, transaction.fraud_status);
        const paymentDetails = extractMidtransPaymentDetails(transaction);

        const payConn = await db.getConnection();
        try {
            await payConn.beginTransaction();

            if (initialStatus.transactionStatus !== 'pending') {
                await payConn.execute(
                    'UPDATE transactions SET status = ? WHERE id_transaction = ?',
                    [initialStatus.transactionStatus, insertedTrxId]
                );
                if (promoRow && ['failed', 'expired'].includes(initialStatus.transactionStatus)) {
                    await payConn.execute(
                        'UPDATE promos SET used_count = GREATEST(0, used_count - 1) WHERE id_promo = ?',
                        [promoRow.id_promo]
                    );
                }
            }

            const sqlPayment = `INSERT INTO payments (
                id_transaction, gateway, gateway_reference,
                payment_code, payment_url, qr_string,
                amount, status, expired_at, paid_at, raw_response
            ) VALUES (?, 'midtrans', ?, ?, ?, ?, ?, ?, ?, ?, ?)`;
            const paymentValues = [
                insertedTrxId,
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

            await payConn.execute(sqlPayment, paymentValues);
            await payConn.commit();
        } catch (payErr) {
            await payConn.rollback();
            console.error('Save payment error:', payErr.message);
            // Tagihan sudah dibuat di Midtrans; webhook akan mensinkronkan payment jika DB gagal sementara
        } finally {
            payConn.release();
        }

        return response(200, sanitizeChargeResponse(transaction, orderId), 'Mengirim data transaksi', res);
    } catch (error) {
        console.error('Create transaction error:', error.message);
        return response(500, null, 'Terjadi kesalahan saat memproses transaksi', res);
    }
});

router.get('/:invoiceNumber', statusRateLimiter, optionalAuth, async (req, res) => {
    try {
        const rawInvoice = String(req.params.invoiceNumber || '').trim();
        if (!rawInvoice || rawInvoice.length > 30) {
            return response(400, null, 'Nomor invoice tidak valid', res);
        }

        const [trxRows] = await db.execute(
            'SELECT id_transaction, id_user, nomor_invoice, status, total_amount FROM transactions WHERE nomor_invoice = ? LIMIT 1',
            [rawInvoice]
        );
        if (trxRows.length === 0) {
            return response(404, null, 'Transaksi tidak ditemukan', res);
        }

        const trx = trxRows[0];
        const token = req.query.token || req.headers['x-status-token'];
        const isAdmin = req.user?.role === 'admin';
        const isOwner = Boolean(req.user?.id_user && trx.id_user && Number(req.user.id_user) === Number(trx.id_user));
        const hasValidToken = verifyStatusToken(trx.nomor_invoice, token);

        if (!isAdmin && !isOwner && !hasValidToken) {
            return response(403, null, 'Akses status transaksi ditolak', res);
        }

        const status = await coreApi.transaction.status(trx.nomor_invoice);
        const syncResult = await syncMidtransStatusToDb(trx.nomor_invoice, status);

        return response(200, {
            order_id: status.order_id || trx.nomor_invoice,
            transaction_status: status.transaction_status || 'pending',
            fraud_status: status.fraud_status || null,
            gross_amount: status.gross_amount ?? trx.total_amount,
            payment_type: status.payment_type || null,
            expiry_time: status.expiry_time || null,
            settlement_time: status.settlement_time || null,
            status: syncResult.nextTrxStatus || trx.status,
        }, 'Data berhasil dikirim', res);
    } catch (error) {
        console.error('Check Midtrans status error:', error.message);
        return response(500, null, 'Gagal memeriksa status transaksi', res);
    }
});

module.exports = router;
