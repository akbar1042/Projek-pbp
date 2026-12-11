const router = require('express').Router();
const response = require('../utils');
const db = require('../connection');
const { verifyAuth, authorizeRole, checkOrigin } = require('../middleware');

const VALID_TRX_STATUSES = ['pending', 'paid', 'processing', 'success', 'failed', 'expired', 'refunded'];
const VALID_ROLES = ['customer', 'admin'];

router.use(verifyAuth, authorizeRole('admin'));

// RINGKASAN STATISTIK ADMIN
router.get('/stats', async (req, res) => {
    try {
        const [[userStats]] = await db.execute(
            'SELECT COUNT(*) AS total_users FROM users'
        );
        const [[gameStats]] = await db.execute(
            'SELECT COUNT(*) AS total_games, SUM(CASE WHEN is_active = 1 THEN 1 ELSE 0 END) AS active_games FROM games'
        );
        const [[productStats]] = await db.execute(
            'SELECT COUNT(*) AS total_products, SUM(CASE WHEN is_active = 1 THEN 1 ELSE 0 END) AS active_products FROM products'
        );
        const [[trxStats]] = await db.execute(
            `SELECT
                COUNT(*) AS total_transactions,
                SUM(CASE WHEN status IN ('paid', 'processing', 'success') THEN 1 ELSE 0 END) AS paid_transactions,
                COALESCE(SUM(CASE WHEN status IN ('paid', 'processing', 'success') THEN total_amount ELSE 0 END), 0) AS total_revenue
            FROM transactions`
        );

        return response(200, {
            total_users: Number(userStats.total_users || 0),
            total_games: Number(gameStats.total_games || 0),
            active_games: Number(gameStats.active_games || 0),
            total_products: Number(productStats.total_products || 0),
            active_products: Number(productStats.active_products || 0),
            total_transactions: Number(trxStats.total_transactions || 0),
            paid_transactions: Number(trxStats.paid_transactions || 0),
            total_revenue: Number(trxStats.total_revenue || 0),
        }, "Statistik admin", res);
    } catch (error) {
        console.error("Admin stats error:", error.message);
        return response(500, null, "Gagal memuat statistik admin", res);
    }
});

// DAFTAR TRANSAKSI (FILTER STATUS & PENCARIAN)
router.get('/transactions', async (req, res) => {
    try {
        const { status, q } = req.query;
        const conditions = [];
        const params = [];

        if (status && String(status).trim() !== '') {
            const cleanStatus = String(status).trim();
            if (!VALID_TRX_STATUSES.includes(cleanStatus)) {
                return response(400, null, "Filter status tidak valid", res);
            }
            conditions.push('t.status = ?');
            params.push(cleanStatus);
        }

        if (q && String(q).trim() !== '') {
            const keyword = `%${String(q).trim()}%`;
            conditions.push('(t.nomor_invoice LIKE ? OR t.game_user_id LIKE ? OR t.game_nickname LIKE ? OR u.username LIKE ?)');
            params.push(keyword, keyword, keyword, keyword);
        }

        const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

        const [rows] = await db.execute(
            `SELECT
                t.id_transaction,
                t.nomor_invoice,
                t.id_user,
                u.username AS user_username,
                u.email AS user_email,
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
                pm.name AS payment_method_name,
                pay.status AS payment_status
            FROM transactions t
            LEFT JOIN users u ON t.id_user = u.id_user
            INNER JOIN products p ON t.id_product = p.id_product
            INNER JOIN product_categories pc ON p.id_category = pc.id_category
            INNER JOIN games g ON pc.id_game = g.id_game
            INNER JOIN payment_methods pm ON t.id_payment_method = pm.id_payment_method
            LEFT JOIN payments pay ON pay.id_transaction = t.id_transaction
            ${whereClause}
            ORDER BY t.created_at DESC
            LIMIT 200`,
            params
        );

        return response(200, rows, "Daftar transaksi", res);
    } catch (error) {
        console.error("Admin transactions error:", error.message);
        return response(500, null, "Gagal memuat daftar transaksi", res);
    }
});

// UPDATE STATUS TRANSAKSI
router.patch('/transactions/:id/status', checkOrigin, async (req, res) => {
    try {
        const trxId = Number(req.params.id);
        const { status } = req.body || {};

        if (!Number.isInteger(trxId) || trxId <= 0) {
            return response(400, null, "ID transaksi tidak valid", res);
        }

        if (!status || !VALID_TRX_STATUSES.includes(String(status))) {
            return response(400, null, "Status transaksi tidak valid", res);
        }

        const [result] = await db.execute(
            'UPDATE transactions SET status = ? WHERE id_transaction = ?',
            [String(status), trxId]
        );

        if (result.affectedRows === 0) {
            return response(404, null, "Transaksi tidak ditemukan", res);
        }

        return response(200, { id_transaction: trxId, status: String(status) }, "Status transaksi diperbarui", res);
    } catch (error) {
        console.error("Admin update trx status error:", error.message);
        return response(500, null, "Gagal memperbarui status transaksi", res);
    }
});

// DAFTAR GAME + KATEGORI
router.get('/games', async (req, res) => {
    try {
        const [games] = await db.execute(
            `SELECT
                g.*,
                COUNT(p.id_product) AS product_count
            FROM games g
            LEFT JOIN product_categories pc ON g.id_game = pc.id_game
            LEFT JOIN products p ON pc.id_category = p.id_category
            GROUP BY g.id_game
            ORDER BY g.id_game ASC`
        );

        const [categories] = await db.execute(
            'SELECT id_category, id_game, name, sort_order FROM product_categories ORDER BY sort_order ASC, id_category ASC'
        );

        const catMap = new Map();
        categories.forEach((cat) => {
            if (!catMap.has(cat.id_game)) catMap.set(cat.id_game, []);
            catMap.get(cat.id_game).push(cat);
        });

        const payload = games.map((game) => ({
            ...game,
            product_count: Number(game.product_count || 0),
            categories: catMap.get(game.id_game) || [],
        }));

        return response(200, payload, "Daftar game", res);
    } catch (error) {
        console.error("Admin get games error:", error.message);
        return response(500, null, "Gagal memuat daftar game", res);
    }
});

// TAMBAH GAME BARU
router.post('/games', checkOrigin, async (req, res) => {
    const conn = await db.getConnection();
    try {
        const {
            name,
            slug,
            publisher = null,
            currency_name = 'Diamonds',
            user_id_label = 'User ID',
            requires_zone_id = 0,
            thumbnail_url = null,
            api_code = null,
            is_active = 1,
            default_category = 'Diamonds',
        } = req.body || {};

        if (typeof name !== 'string' || !name.trim()) {
            return response(400, null, "Nama game wajib diisi", res);
        }

        const cleanName = name.trim();
        const cleanSlug = (typeof slug === 'string' && slug.trim())
            ? slug.trim().toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-|-$/g, '')
            : cleanName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

        if (!cleanSlug) {
            return response(400, null, "Slug game tidak valid", res);
        }

        await conn.beginTransaction();

        const [insertGame] = await conn.execute(
            `INSERT INTO games (
                name, slug, publisher, currency_name, user_id_label,
                requires_zone_id, thumbnail_url, api_code, is_active
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
                cleanName,
                cleanSlug,
                publisher ? String(publisher).trim().slice(0, 100) : null,
                String(currency_name || 'Diamonds').trim().slice(0, 50),
                String(user_id_label || 'User ID').trim().slice(0, 50),
                Number(requires_zone_id) ? 1 : 0,
                thumbnail_url ? String(thumbnail_url).trim().slice(0, 255) : null,
                api_code ? String(api_code).trim().slice(0, 20) : null,
                Number(is_active) === 0 ? 0 : 1,
            ]
        );

        const newGameId = insertGame.insertId;
        if (default_category && String(default_category).trim()) {
            await conn.execute(
                'INSERT INTO product_categories (id_game, name, sort_order) VALUES (?, ?, 1)',
                [newGameId, String(default_category).trim().slice(0, 50)]
            );
        }

        await conn.commit();
        return response(201, { id_game: newGameId, name: cleanName, slug: cleanSlug }, "Game berhasil ditambahkan", res);
    } catch (error) {
        await conn.rollback();
        if (error.code === 'ER_DUP_ENTRY') {
            return response(400, null, "Slug game sudah digunakan", res);
        }
        console.error("Admin create game error:", error.message);
        return response(500, null, "Gagal menambahkan game", res);
    } finally {
        conn.release();
    }
});

// UPDATE GAME
router.patch('/games/:id', checkOrigin, async (req, res) => {
    try {
        const gameId = Number(req.params.id);
        if (!Number.isInteger(gameId) || gameId <= 0) {
            return response(400, null, "ID game tidak valid", res);
        }

        const allowedFields = [
            'name',
            'publisher',
            'user_id_label',
            'requires_zone_id',
            'thumbnail_url',
            'api_code',
            'is_active',
        ];
        const updates = [];
        const params = [];

        for (const field of allowedFields) {
            if (Object.prototype.hasOwnProperty.call(req.body || {}, field)) {
                if (field === 'requires_zone_id' || field === 'is_active') {
                    updates.push(`${field} = ?`);
                    params.push(Number(req.body[field]) ? 1 : 0);
                } else if (field === 'name') {
                    const clean = String(req.body[field] || '').trim();
                    if (!clean) return response(400, null, "Nama game tidak boleh kosong", res);
                    updates.push(`${field} = ?`);
                    params.push(clean.slice(0, 100));
                } else {
                    const val = req.body[field];
                    updates.push(`${field} = ?`);
                    params.push(val === null || String(val).trim() === '' ? null : String(val).trim());
                }
            }
        }

        if (updates.length === 0) {
            return response(400, null, "Tidak ada data yang diperbarui", res);
        }

        params.push(gameId);
        const [result] = await db.execute(
            `UPDATE games SET ${updates.join(', ')} WHERE id_game = ?`,
            params
        );

        if (result.affectedRows === 0) {
            return response(404, null, "Game tidak ditemukan", res);
        }

        return response(200, { id_game: gameId }, "Data game diperbarui", res);
    } catch (error) {
        console.error("Admin update game error:", error.message);
        return response(500, null, "Gagal memperbarui game", res);
    }
});

// DAFTAR PRODUK
router.get('/products', async (req, res) => {
    try {
        const { id_game } = req.query;
        const conditions = [];
        const params = [];

        if (id_game !== undefined && String(id_game).trim() !== '') {
            const parsedGameId = Number(id_game);
            if (!Number.isInteger(parsedGameId) || parsedGameId <= 0) {
                return response(400, null, "Filter id_game tidak valid", res);
            }
            conditions.push('g.id_game = ?');
            params.push(parsedGameId);
        }

        const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

        const [rows] = await db.execute(
            `SELECT
                p.id_product,
                p.id_category,
                p.sku_code,
                p.name,
                p.base_amount,
                p.bonus_amount,
                p.cost_price,
                p.price,
                p.image_url,
                p.is_active,
                p.sort_order,
                pc.name AS category_name,
                g.id_game,
                g.name AS game_name
            FROM products p
            INNER JOIN product_categories pc ON p.id_category = pc.id_category
            INNER JOIN games g ON pc.id_game = g.id_game
            ${whereClause}
            ORDER BY g.id_game ASC, pc.sort_order ASC, p.sort_order ASC, p.id_product ASC`,
            params
        );

        return response(200, rows, "Daftar produk", res);
    } catch (error) {
        console.error("Admin get products error:", error.message);
        return response(500, null, "Gagal memuat daftar produk", res);
    }
});

// TAMBAH PRODUK BARU
router.post('/products', checkOrigin, async (req, res) => {
    try {
        const {
            id_category,
            sku_code,
            name,
            base_amount = 0,
            bonus_amount = 0,
            cost_price,
            price,
            image_url = null,
            sort_order = 0,
            is_active = 1,
        } = req.body || {};

        const catId = Number(id_category);
        const parsedCost = Number(cost_price);
        const parsedPrice = Number(price);

        if (!Number.isInteger(catId) || catId <= 0) {
            return response(400, null, "Kategori produk wajib dipilih", res);
        }
        if (typeof sku_code !== 'string' || !sku_code.trim()) {
            return response(400, null, "SKU produk wajib diisi", res);
        }
        if (typeof name !== 'string' || !name.trim()) {
            return response(400, null, "Nama produk wajib diisi", res);
        }
        if (!Number.isFinite(parsedCost) || parsedCost < 0 || !Number.isFinite(parsedPrice) || parsedPrice <= 0) {
            return response(400, null, "Harga modal dan harga jual harus angka yang valid", res);
        }

        const [catRows] = await db.execute(
            'SELECT id_category FROM product_categories WHERE id_category = ? LIMIT 1',
            [catId]
        );
        if (catRows.length === 0) {
            return response(404, null, "Kategori tidak ditemukan", res);
        }

        const [result] = await db.execute(
            `INSERT INTO products (
                id_category, sku_code, name, base_amount, bonus_amount,
                cost_price, price, image_url, is_active, sort_order
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
                catId,
                sku_code.trim().toUpperCase().slice(0, 50),
                name.trim().slice(0, 100),
                Math.max(0, parseInt(base_amount, 10) || 0),
                Math.max(0, parseInt(bonus_amount, 10) || 0),
                parsedCost,
                parsedPrice,
                image_url ? String(image_url).trim().slice(0, 255) : null,
                Number(is_active) === 0 ? 0 : 1,
                parseInt(sort_order, 10) || 0,
            ]
        );

        return response(201, { id_product: result.insertId }, "Produk berhasil ditambahkan", res);
    } catch (error) {
        if (error.code === 'ER_DUP_ENTRY') {
            return response(400, null, "SKU produk sudah digunakan", res);
        }
        console.error("Admin create product error:", error.message);
        return response(500, null, "Gagal menambahkan produk", res);
    }
});

// UPDATE PRODUK
router.patch('/products/:id', checkOrigin, async (req, res) => {
    try {
        const productId = Number(req.params.id);
        if (!Number.isInteger(productId) || productId <= 0) {
            return response(400, null, "ID produk tidak valid", res);
        }

        const updates = [];
        const params = [];
        const body = req.body || {};

        if (Object.prototype.hasOwnProperty.call(body, 'name')) {
            const cleanName = String(body.name || '').trim();
            if (!cleanName) return response(400, null, "Nama produk tidak boleh kosong", res);
            updates.push('name = ?');
            params.push(cleanName.slice(0, 100));
        }
        if (Object.prototype.hasOwnProperty.call(body, 'price')) {
            const parsedPrice = Number(body.price);
            if (!Number.isFinite(parsedPrice) || parsedPrice <= 0) {
                return response(400, null, "Harga jual tidak valid", res);
            }
            updates.push('price = ?');
            params.push(parsedPrice);
        }
        if (Object.prototype.hasOwnProperty.call(body, 'cost_price')) {
            const parsedCost = Number(body.cost_price);
            if (!Number.isFinite(parsedCost) || parsedCost < 0) {
                return response(400, null, "Harga modal tidak valid", res);
            }
            updates.push('cost_price = ?');
            params.push(parsedCost);
        }
        if (Object.prototype.hasOwnProperty.call(body, 'base_amount')) {
            updates.push('base_amount = ?');
            params.push(Math.max(0, parseInt(body.base_amount, 10) || 0));
        }
        if (Object.prototype.hasOwnProperty.call(body, 'bonus_amount')) {
            updates.push('bonus_amount = ?');
            params.push(Math.max(0, parseInt(body.bonus_amount, 10) || 0));
        }
        if (Object.prototype.hasOwnProperty.call(body, 'image_url')) {
            const url = body.image_url ? String(body.image_url).trim().slice(0, 255) : null;
            updates.push('image_url = ?');
            params.push(url);
        }
        if (Object.prototype.hasOwnProperty.call(body, 'sort_order')) {
            updates.push('sort_order = ?');
            params.push(parseInt(body.sort_order, 10) || 0);
        }
        if (Object.prototype.hasOwnProperty.call(body, 'is_active')) {
            updates.push('is_active = ?');
            params.push(Number(body.is_active) ? 1 : 0);
        }

        if (updates.length === 0) {
            return response(400, null, "Tidak ada data produk yang diperbarui", res);
        }

        params.push(productId);
        const [result] = await db.execute(
            `UPDATE products SET ${updates.join(', ')} WHERE id_product = ?`,
            params
        );

        if (result.affectedRows === 0) {
            return response(404, null, "Produk tidak ditemukan", res);
        }

        return response(200, { id_product: productId }, "Produk berhasil diperbarui", res);
    } catch (error) {
        console.error("Admin update product error:", error.message);
        return response(500, null, "Gagal memperbarui produk", res);
    }
});

// DAFTAR PENGGUNA
router.get('/users', async (req, res) => {
    try {
        const [rows] = await db.execute(
            `SELECT
                u.id_user,
                u.email,
                u.username,
                u.no_hp AS phone,
                u.role,
                u.tgl_buat AS created_at,
                COUNT(t.id_transaction) AS transaction_count
            FROM users u
            LEFT JOIN transactions t ON u.id_user = t.id_user
            GROUP BY u.id_user
            ORDER BY u.tgl_buat DESC`
        );

        const payload = rows.map((row) => ({
            ...row,
            transaction_count: Number(row.transaction_count || 0),
        }));

        return response(200, payload, "Daftar pengguna", res);
    } catch (error) {
        console.error("Admin get users error:", error.message);
        return response(500, null, "Gagal memuat daftar pengguna", res);
    }
});

// UBAH ROLE PENGGUNA
router.patch('/users/:id/role', checkOrigin, async (req, res) => {
    try {
        const targetId = Number(req.params.id);
        const { role } = req.body || {};

        if (!Number.isInteger(targetId) || targetId <= 0) {
            return response(400, null, "ID pengguna tidak valid", res);
        }

        if (!role || !VALID_ROLES.includes(String(role))) {
            return response(400, null, "Role tidak valid", res);
        }

        if (targetId === Number(req.user.id_user) && role !== 'admin') {
            return response(400, null, "Tidak dapat menurunkan role akun sendiri", res);
        }

        const [result] = await db.execute(
            'UPDATE users SET role = ? WHERE id_user = ?',
            [String(role), targetId]
        );

        if (result.affectedRows === 0) {
            return response(404, null, "Pengguna tidak ditemukan", res);
        }

        return response(200, { id_user: targetId, role: String(role) }, "Role pengguna diperbarui", res);
    } catch (error) {
        console.error("Admin update user role error:", error.message);
        return response(500, null, "Gagal memperbarui role pengguna", res);
    }
});

module.exports = router;
