const crypto = require('crypto');
const router = require('express').Router();
const response = require('../utils');
const db = require('../connection');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const { verifyAuth, checkOrigin, createRateLimiter } = require('../middleware');

const isProduction = process.env.IS_PRODUCTION === 'true';

const cookieOptions = {
    httpOnly: true,
    secure: isProduction,
    sameSite: process.env.COOKIE_SAMESITE || 'lax',
    path: '/',
};

const DUMMY_BCRYPT_HASH = '$2b$12$92IXUNpkjO0rOQ5byMi.Ye4oKoEa3Ro9llC/.og/at2.uheWG/igi';

const authRateLimiter = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    max: 25,
    message: "Terlalu banyak percobaan autentikasi. Coba lagi beberapa menit lagi.",
});

const refreshRateLimiter = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    max: 60,
    message: "Terlalu banyak permintaan pembaruan sesi. Coba lagi nanti.",
});

const sensitiveActionLimiter = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    max: 15,
    message: "Terlalu banyak percobaan perubahan akun. Coba lagi beberapa menit lagi.",
});

const hashToken = (token) => {
    return crypto.createHash('sha256').update(String(token)).digest('hex');
};

const sanitizeUser = (user) => {
    if (!user) return null;
    return {
        id_user: user.id_user,
        email: user.email,
        username: user.username,
        phone: user.phone ?? null,
        role: user.role,
        created_at: user.created_at ?? null,
    };
};

const generateTokens = (user) => {
    const accessToken = jwt.sign(
        { id_user: user.id_user, role: user.role },
        process.env.ACCESS_TOKEN,
        { expiresIn: '15m' }
    );

    const refreshToken = jwt.sign(
        { id_user: user.id_user, jti: crypto.randomUUID() },
        process.env.REFRESH_TOKEN,
        { expiresIn: '7d' }
    );

    return { accessToken, refreshToken };
};

const setAuthCookies = (res, accessToken, refreshToken) => {
    res.cookie('accessToken', accessToken, {
        ...cookieOptions,
        maxAge: 15 * 60 * 1000,
    });
    res.cookie('refreshToken', refreshToken, {
        ...cookieOptions,
        maxAge: 7 * 24 * 60 * 60 * 1000,
    });
};

const clearAuthCookies = (res) => {
    res.clearCookie('accessToken', cookieOptions);
    res.clearCookie('refreshToken', cookieOptions);
};

// REGISTER
router.post('/register', checkOrigin, authRateLimiter, async (req, res) => {
    try {
        const { email, username, password } = req.body || {};

        if (
            typeof email !== 'string' ||
            typeof username !== 'string' ||
            typeof password !== 'string'
        ) {
            return response(400, null, "Email, username, dan password wajib diisi!", res);
        }

        const emailBersih = email.trim().toLowerCase();
        const usernameBersih = username.trim();

        if (!emailBersih || emailBersih.length > 80 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailBersih)) {
            return response(400, null, "Format email tidak valid", res);
        }

        if (
            usernameBersih.length < 5 ||
            usernameBersih.length > 20 ||
            usernameBersih.includes(' ')
        ) {
            return response(400, null, "Username harus 5-20 karakter tanpa spasi", res);
        }

        if (
            password.length < 8 ||
            Buffer.byteLength(password, 'utf8') > 72
        ) {
            return response(400, null, "Password harus minimal 8 karakter dan maksimal 72 byte", res);
        }

        const hashed = await bcrypt.hash(password, 12);

        const sql = `
            INSERT INTO users (email, username, password_hash)
            VALUES (?, ?, ?)
        `;

        await db.execute(sql, [
            emailBersih,
            usernameBersih,
            hashed,
        ]);

        return response(201, null, "Registrasi berhasil", res);
    } catch (error) {
        if (error.code === 'ER_DUP_ENTRY') {
            const msg = String(error.message || '').toLowerCase();
            if (msg.includes('uk_users_username') || msg.includes('username')) {
                return response(400, null, "Username sudah digunakan!", res);
            }
            return response(400, null, "Email telah didaftarkan!", res);
        }

        console.error("Register error:", error.message);
        return response(500, null, "Terjadi kesalahan di server", res);
    }
});

// LOGIN
router.post('/login', checkOrigin, authRateLimiter, async (req, res) => {
    try {
        const { identifier, email, password } = req.body || {};
        const rawIdentifier = typeof identifier === 'string' ? identifier : email;

        if (
            typeof rawIdentifier !== 'string' ||
            typeof password !== 'string' ||
            !rawIdentifier.trim() ||
            !password
        ) {
            return response(400, null, "Email/username dan password wajib diisi", res);
        }

        const cleanId = rawIdentifier.trim();
        const sql = `
            SELECT id_user, email, username, no_hp AS phone, role, password_hash, tgl_buat AS created_at
            FROM users
            WHERE email = ? OR username = ?
            LIMIT 1
        `;

        const [rows] = await db.execute(sql, [cleanId.toLowerCase(), cleanId]);
        const user = rows[0];
        const passwordValid = await bcrypt.compare(password, user ? user.password_hash : DUMMY_BCRYPT_HASH);

        if (!user || !passwordValid) {
            return response(401, null, "Email/username atau password salah", res);
        }

        const { accessToken, refreshToken } = generateTokens(user);
        const tokenHash = hashToken(refreshToken);
        const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

        await db.execute(
            'DELETE FROM refresh_tokens WHERE id_user = ? AND expires_at <= NOW()',
            [user.id_user]
        );

        await db.execute(
            `INSERT INTO refresh_tokens (id_user, token, expires_at)
             VALUES (?, ?, ?)`,
            [user.id_user, tokenHash, expiresAt]
        );

        setAuthCookies(res, accessToken, refreshToken);
        return response(200, sanitizeUser(user), "Login berhasil", res);
    } catch (error) {
        console.error("Login error:", error.message);
        return response(500, null, "Terjadi kesalahan server", res);
    }
});

// REFRESH TOKEN ROTATION (POST, dengan Reuse Detection)
router.post('/refresh', checkOrigin, refreshRateLimiter, async (req, res) => {
    const oldRefreshToken = req.cookies?.refreshToken;
    if (!oldRefreshToken) {
        return response(401, null, "Tidak ada refresh token", res);
    }

    const conn = await db.getConnection();
    try {
        await conn.beginTransaction();

        const oldTokenHash = hashToken(oldRefreshToken);
        const [rows] = await conn.execute(
            'SELECT id_token, id_user, expires_at FROM refresh_tokens WHERE token = ? LIMIT 1 FOR UPDATE',
            [oldTokenHash]
        );
        const storedToken = rows[0];

        if (!storedToken) {
            try {
                const decoded = jwt.verify(oldRefreshToken, process.env.REFRESH_TOKEN);
                if (decoded?.id_user) {
                    await conn.execute('DELETE FROM refresh_tokens WHERE id_user = ?', [decoded.id_user]);
                }
            } catch {
                // Token tidak valid atau expired
            }
            await conn.commit();
            clearAuthCookies(res);
            return response(403, null, "Indikasi pencurian token. Silakan login kembali", res);
        }

        if (new Date(storedToken.expires_at) <= new Date()) {
            await conn.execute('DELETE FROM refresh_tokens WHERE id_token = ?', [storedToken.id_token]);
            await conn.commit();
            clearAuthCookies(res);
            return response(401, null, "Refresh token telah kadaluarsa", res);
        }

        const decoded = jwt.verify(oldRefreshToken, process.env.REFRESH_TOKEN);

        // Hapus hanya token sesi yang dirotasi agar sesi device lain tetap aktif
        await conn.execute('DELETE FROM refresh_tokens WHERE id_token = ?', [storedToken.id_token]);

        const [users] = await conn.execute(
            'SELECT id_user, email, username, no_hp AS phone, role, tgl_buat AS created_at FROM users WHERE id_user = ? LIMIT 1',
            [decoded.id_user]
        );

        if (users.length === 0) {
            await conn.commit();
            clearAuthCookies(res);
            return response(401, null, "Pengguna tidak ditemukan", res);
        }

        const { accessToken, refreshToken: newRefreshToken } = generateTokens(users[0]);
        const newTokenHash = hashToken(newRefreshToken);
        const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

        await conn.execute(
            `INSERT INTO refresh_tokens (id_user, token, expires_at)
             VALUES (?, ?, ?)`,
            [users[0].id_user, newTokenHash, expiresAt]
        );

        await conn.commit();
        setAuthCookies(res, accessToken, newRefreshToken);
        return response(200, sanitizeUser(users[0]), "Token telah diperbarui", res);
    } catch (error) {
        await conn.rollback();
        clearAuthCookies(res);
        return response(401, null, "Refresh token tidak valid atau telah kadaluarsa", res);
    } finally {
        conn.release();
    }
});

// LOGOUT
router.post('/logout', checkOrigin, async (req, res) => {
    try {
        const refreshToken = req.cookies?.refreshToken;
        if (refreshToken) {
            await db.execute('DELETE FROM refresh_tokens WHERE token = ?', [hashToken(refreshToken)]);
        }
    } catch (error) {
        console.error("Logout cleanup error:", error.message);
    }

    clearAuthCookies(res);
    return response(200, null, "Berhasil Logout", res);
});

// PROFIL USER AKTIF
router.get('/me', verifyAuth, async (req, res) => {
    try {
        const [rows] = await db.execute(
            'SELECT id_user, email, username, no_hp AS phone, role, tgl_buat AS created_at FROM users WHERE id_user = ? LIMIT 1',
            [req.user.id_user]
        );

        if (rows.length === 0) {
            return response(404, null, "Pengguna tidak ditemukan", res);
        }

        return response(200, sanitizeUser(rows[0]), "Profil pengguna", res);
    } catch (error) {
        console.error("Get me error:", error.message);
        return response(500, null, "Terjadi kesalahan di server", res);
    }
});

// UPDATE PROFIL (username & nomor HP dengan konfirmasi password)
router.patch('/me', verifyAuth, checkOrigin, sensitiveActionLimiter, async (req, res) => {
    try {
        const id = req.user.id_user;
        const { username, phone, password } = req.body || {};

        if (typeof username !== 'string' || typeof password !== 'string' || !password) {
            return response(400, null, "Username dan konfirmasi password wajib diisi", res);
        }

        const usernameBersih = username.trim();
        if (
            usernameBersih.length < 5 ||
            usernameBersih.length > 20 ||
            usernameBersih.includes(' ')
        ) {
            return response(400, null, "Username harus 5-20 karakter tanpa spasi", res);
        }

        let phoneBersih = null;
        if (phone !== undefined && phone !== null && String(phone).trim() !== '') {
            phoneBersih = String(phone).trim();
            if (phoneBersih.length > 20) {
                return response(400, null, "Nomor telepon maksimal 20 karakter", res);
            }
        }

        const [rows] = await db.execute(
            'SELECT password_hash FROM users WHERE id_user = ? LIMIT 1',
            [id]
        );

        if (rows.length === 0) {
            return response(404, null, "Pengguna tidak ditemukan", res);
        }

        const isMatch = await bcrypt.compare(password, rows[0].password_hash);
        if (!isMatch) {
            return response(401, null, "Password konfirmasi salah", res);
        }

        await db.execute(
            'UPDATE users SET username = ?, no_hp = ? WHERE id_user = ?',
            [usernameBersih, phoneBersih, id]
        );

        const [updatedRows] = await db.execute(
            'SELECT id_user, email, username, no_hp AS phone, role, tgl_buat AS created_at FROM users WHERE id_user = ? LIMIT 1',
            [id]
        );

        return response(200, sanitizeUser(updatedRows[0]), "Profil berhasil diperbarui", res);
    } catch (error) {
        if (error.code === 'ER_DUP_ENTRY') {
            return response(400, null, "Username sudah digunakan!", res);
        }
        console.error("Update profil error:", error.message);
        return response(500, null, "Gagal memperbarui profil", res);
    }
});

// GANTI PASSWORD
router.patch('/me/password', verifyAuth, checkOrigin, sensitiveActionLimiter, async (req, res) => {
    try {
        const id = req.user.id_user;
        const { passwordLama, passwordBaru } = req.body || {};

        if (
            typeof passwordLama !== 'string' ||
            typeof passwordBaru !== 'string' ||
            !passwordLama ||
            !passwordBaru
        ) {
            return response(400, null, "Password lama dan password baru wajib diisi", res);
        }

        if (
            passwordBaru.length < 8 ||
            Buffer.byteLength(passwordBaru, 'utf8') > 72
        ) {
            return response(400, null, "Password baru harus minimal 8 karakter dan maksimal 72 byte", res);
        }

        if (passwordLama === passwordBaru) {
            return response(400, null, "Password baru harus berbeda dari password lama", res);
        }

        const [rows] = await db.execute(
            'SELECT id_user, role, password_hash FROM users WHERE id_user = ? LIMIT 1',
            [id]
        );

        if (rows.length === 0) {
            return response(404, null, "Pengguna tidak ditemukan", res);
        }

        const isMatch = await bcrypt.compare(passwordLama, rows[0].password_hash);
        if (!isMatch) {
            return response(401, null, "Password lama salah", res);
        }

        const hashed = await bcrypt.hash(passwordBaru, 12);

        await db.execute(
            'UPDATE users SET password_hash = ? WHERE id_user = ?',
            [hashed, id]
        );

        // Revoke semua sesi lama & terbitkan sesi baru untuk perangkat ini
        await db.execute('DELETE FROM refresh_tokens WHERE id_user = ?', [id]);
        const { accessToken, refreshToken } = generateTokens(rows[0]);
        const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
        await db.execute(
            'INSERT INTO refresh_tokens (id_user, token, expires_at) VALUES (?, ?, ?)',
            [id, hashToken(refreshToken), expiresAt]
        );
        setAuthCookies(res, accessToken, refreshToken);

        return response(200, null, "Password berhasil diperbarui", res);
    } catch (error) {
        console.error("Update password error:", error.message);
        return response(500, null, "Gagal memperbarui password", res);
    }
});

// RIWAYAT TRANSAKSI USER LOGIN
router.get('/me/transactions', verifyAuth, async (req, res) => {
    try {
        const [rows] = await db.execute(
            `SELECT
                t.id_transaction,
                t.nomor_invoice,
                t.game_user_id,
                t.game_zone_id,
                t.game_nickname,
                t.product_name,
                t.quantity,
                t.unit_price,
                t.discount_amount,
                t.fee_amount,
                t.total_amount,
                t.status,
                t.created_at,
                g.id_game,
                g.name AS game_name,
                g.thumbnail_url AS game_thumbnail,
                pm.name AS payment_method_name,
                pm.code AS payment_method_code,
                pay.status AS payment_status,
                pay.payment_code,
                pay.expired_at,
                pay.paid_at
            FROM transactions t
            INNER JOIN products p ON t.id_product = p.id_product
            INNER JOIN product_categories pc ON p.id_category = pc.id_category
            INNER JOIN games g ON pc.id_game = g.id_game
            INNER JOIN payment_methods pm ON t.id_payment_method = pm.id_payment_method
            LEFT JOIN payments pay ON pay.id_transaction = t.id_transaction
            WHERE t.id_user = ?
            ORDER BY t.created_at DESC
            LIMIT 100`,
            [req.user.id_user]
        );

        return response(200, rows, "Riwayat transaksi pengguna", res);
    } catch (error) {
        console.error("Get user transactions error:", error.message);
        return response(500, null, "Gagal memuat riwayat transaksi", res);
    }
});

module.exports = router;
