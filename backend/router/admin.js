const router = require('express').Router();
const response = require('../utils');
const db = require('../connection');
const { verifyAuth, authorizeRole, checkOrigin, isSafeHttpOrRelativeUrl } = require('../middleware');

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
            banner_url = null,
            api_code = null,
            is_active = 1,
            default_category = 'Diamonds',
        } = req.body || {};

        if (typeof name !== 'string' || !name.trim()) {
            return response(400, null, "Nama game wajib diisi", res);
        }

        if (thumbnail_url !== null && String(thumbnail_url).trim() !== '' && !isSafeHttpOrRelativeUrl(String(thumbnail_url))) {
            return response(400, null, "URL thumbnail tidak valid (hanya izinkan http/https atau path relatif /)", res);
        }
        if (banner_url !== null && String(banner_url).trim() !== '' && !isSafeHttpOrRelativeUrl(String(banner_url))) {
            return response(400, null, "URL banner tidak valid (hanya izinkan http/https atau path relatif /)", res);
        }

        const cleanName = name.trim().slice(0, 100);
        const cleanSlug = (typeof slug === 'string' && slug.trim())
            ? slug.trim().toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-|-$/g, '').slice(0, 100)
            : cleanName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 100);

        if (!cleanSlug) {
            return response(400, null, "Slug game tidak valid", res);
        }

        await conn.beginTransaction();

        const [insertGame] = await conn.execute(
            `INSERT INTO games (
                name, slug, publisher, currency_name, user_id_label,
                requires_zone_id, thumbnail_url, banner_url, api_code, is_active
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
                cleanName,
                cleanSlug,
                publisher ? String(publisher).trim().slice(0, 100) : null,
                String(currency_name || 'Diamonds').trim().slice(0, 50),
                String(user_id_label || 'User ID').trim().slice(0, 50),
                Number(requires_zone_id) ? 1 : 0,
                thumbnail_url && String(thumbnail_url).trim() ? String(thumbnail_url).trim().slice(0, 255) : null,
                banner_url && String(banner_url).trim() ? String(banner_url).trim().slice(0, 255) : null,
                api_code && String(api_code).trim() ? String(api_code).trim().slice(0, 20) : null,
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
            'currency_name',
            'user_id_label',
            'requires_zone_id',
            'thumbnail_url',
            'banner_url',
            'api_code',
            'is_active',
        ];
        const maxLengths = {
            name: 100,
            publisher: 100,
            currency_name: 50,
            user_id_label: 50,
            thumbnail_url: 255,
            banner_url: 255,
            api_code: 20,
        };
        const updates = [];
        const params = [];
        
        for (const field of allowedFields) {
            if (Object.hasOwn(req.body || {}, field)) {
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
                    const cleanVal = val === null || String(val).trim() === '' ? null : String(val).trim();
                    if (cleanVal !== null && (field === 'thumbnail_url' || field === 'banner_url') && !isSafeHttpOrRelativeUrl(cleanVal)) {
                        return response(400, null, `URL ${field} tidak valid`, res);
                    }
                    updates.push(`${field} = ?`);
                    params.push(cleanVal === null ? null : cleanVal.slice(0, maxLengths[field] || 255));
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

// HAPUS GAME
router.delete('/games/:id', checkOrigin, async(req,res)=>{
    try {
        const gameId = Number(req.params.id);
        if (!gameId || !Number.isFinite(gameId) || !Number.isInteger(gameId) || gameId <= 0) {
            return response(400, null, 'Invalid ID Game', res);
        }
        const [result] = await db.execute(
            'DELETE FROM games WHERE id_game = ?',
            [gameId]
        );
        if (result.affectedRows === 0) {
            return response(404, null, 'Games tidak ditemukan', res);
        }
        return response(200, null, 'Game berhasil dihapus', res);
    } catch (error) {
        if (error.code === 'ER_ROW_IS_REFERENCED_2') {
            return response(409, null, "Gagal menghapus game karna terdapat foreign key di tabel lain", res);
        }
        console.error("Admin delete game error:", error.message);
        return response(500, null, "Gagal menghapus game", res);
    }
})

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
        if (image_url !== null && String(image_url).trim() !== '' && !isSafeHttpOrRelativeUrl(String(image_url))) {
            return response(400, null, "URL gambar produk tidak valid", res);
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
        
        if (Object.hasOwn(body, 'name')) {
            const cleanName = String(body.name || '').trim();
            if (!cleanName) return response(400, null, "Nama produk tidak boleh kosong", res);
            updates.push('name = ?');
            params.push(cleanName.slice(0, 100));
        }
        if (Object.hasOwn(body, 'price')) {
            const parsedPrice = Number(body.price);
            if (!Number.isFinite(parsedPrice) || parsedPrice <= 0) {
                return response(400, null, "Harga jual tidak valid", res);
            }
            updates.push('price = ?');
            params.push(parsedPrice);
        }
        if (Object.hasOwn(body, 'cost_price')) {
            const parsedCost = Number(body.cost_price);
            if (!Number.isFinite(parsedCost) || parsedCost < 0) {
                return response(400, null, "Harga modal tidak valid", res);
            }
            updates.push('cost_price = ?');
            params.push(parsedCost);
        }
        if (Object.hasOwn(body, 'base_amount')) {
            updates.push('base_amount = ?');
            params.push(Math.max(0, parseInt(body.base_amount, 10) || 0));
        }
        if (Object.hasOwn(body, 'bonus_amount')) {
            updates.push('bonus_amount = ?');
            params.push(Math.max(0, parseInt(body.bonus_amount, 10) || 0));
        }
        if (Object.hasOwn(body, 'image_url')) {
            const url = body.image_url && String(body.image_url).trim() ? String(body.image_url).trim().slice(0, 255) : null;
            if (url !== null && !isSafeHttpOrRelativeUrl(url)) {
                return response(400, null, "URL gambar produk tidak valid", res);
            }
            updates.push('image_url = ?');
            params.push(url);
        }
        if (Object.hasOwn(body, 'sort_order')) {
            updates.push('sort_order = ?');
            params.push(parseInt(body.sort_order, 10) || 0);
        }
        if (Object.hasOwn(body, 'is_active')) {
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

// HAPUS PRODUK
router.delete('/products/:id', checkOrigin, async(req,res)=>{
    try {
        const productId = Number(req.params.id)
        if (!productId || !Number.isFinite(productId) || !Number.isInteger(productId) || productId <= 0) {
            return response(400, null, 'Invalid ID produk', res);
        }
        const [result] = await db.execute(
            'DELETE FROM products WHERE id_product = ?',
            [productId]
        );
        if (result.affectedRows === 0) {
            return response(404, null, 'Produk tidak ditemukan', res);
        }
        return response(200, null, 'Produk berhasil dihapus', res);
    } catch (error) {
        if (error.code === 'ER_ROW_IS_REFERENCED_2') {
            return response(409, null, "Gagal menghapus produk karna terdapat foreign key di tabel lain", res);
        }
        console.error("Admin delete produk error:", error.message);
        return response(500, null, "Gagal menghapus produk", res);
    }
})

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

        await db.execute('DELETE FROM refresh_tokens WHERE id_user = ?', [targetId]);
        
        return response(200, { id_user: targetId, role: String(role) }, "Role pengguna diperbarui", res);
    } catch (error) {
        console.error("Admin update user role error:", error.message);
        return response(500, null, "Gagal memperbarui role pengguna", res);
    }
});

// HAPUS USER
router.delete('/users/:id', checkOrigin, async(req,res)=>{
    try {
        const userId = Number(req.params.id);

        if (!Number.isInteger(userId) || userId <= 0) {
            return response(400, null, "ID pengguna tidak valid", res);
        }
        
        if (userId === Number(req.user.id_user)) {
            return response(400, null, 'Tidak boleh menghapus akun sendiri', res);
        }

        const [result] = await db.execute(
            'DELETE FROM users WHERE id_user = ?',
            [userId]
        );

        if (result.affectedRows === 0) {
            return response(404, null, 'User tidak ditemukan', res);
        }
        
        return response(200, null, 'User berhasil dihapus', res);
    } catch (error) {
        if (error.code === 'ER_ROW_IS_REFERENCED_2') {
            return response(409, null, "Gagal menghapus user karna terdapat foreign key di tabel lain", res);
        }
        console.error("Admin delete user error:", error.message);
        return response(500, null, "Gagal menghapus user", res);
    }
});

// DAFTAR PROMO
router.get('/promos', async(req, res)=>{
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
                p.id_promo,
                p.code,
                p.description,
                p.discount_type,
                p.discount_value,
                p.max_discount,
                p.min_purchase,
                p.quota,
                p.used_count,
                p.start_at,
                p.end_at,
                p.is_active,
                p.banner_url,
                g.id_game,
                g.name AS game_name
            FROM promos p
            LEFT OUTER JOIN games g ON p.id_game = g.id_game
            ${whereClause}
            ORDER BY g.id_game ASC, p.used_count DESC, p.is_active DESC`,
            params
        );

        return response(200, rows, "Daftar promo", res);
    } catch (error) {
        console.error("Admin get promos error:", error.message);
        return response(500, null, "Gagal memuat daftar promo", res);
    }    
})

// UPDATE PROMO
router.post('/promos', checkOrigin, async(req,res)=>{
    try {
        const {
            id_game = null,
            code,
            description = null,
            discount_type,
            discount_value,
            max_discount = null,
            min_purchase = 0.00,
            quota = null,
            used_count = 0,
            start_at,
            end_at,
            is_active = 1,
            banner_url = null
        } = req.body || {};

        const gameId = id_game !== null ? Number(id_game) : null;
        const parsedMax = max_discount !== null ? Number(max_discount) : null;
        const parsedValue = Number(discount_value);
        const parsedQuota = quota === 0 ? Number(quota) : quota !== null ? Number(quota) : null;
        const parsedStart = new Date(start_at);
        const parsedEnd = new Date(end_at);
        
        // Validasi apakah string ISO-nya valid
        if (Number.isNaN(parsedStart.getTime()) || Number.isNaN(parsedEnd.getTime())) {
            return response(400, null, "Format tanggal tidak valid!", res);
        }

        if(parsedEnd <= parsedStart){
            return response(400, null, "Tgl berakhir harus diatas tgl mulai", res);
        }

        if (typeof code !== 'string' || !code.trim()) {
            return response(400, null, "Kode promo wajib diisi", res);
        }
        if (discount_type !== 'fixed' && discount_type !== 'percent') {
            return response(400, null, "Tipe diskon hanya fixed atau percent", res);
        }
        if (parsedQuota !== null) {
            if (!Number.isFinite(parsedQuota) || parsedQuota < 0 || !Number.isFinite(parsedQuota) || parsedQuota <= 0) {
                return response(400, null, "Kuota harus angka yang valid", res);
            }
        }
        if(gameId !== null){
            if (!Number.isInteger(gameId) || gameId <= 0) {
                return response(400, null, "ID Game invalid", res);
            }
        }
        if (!Number.isFinite(parsedValue) || parsedValue < 0 || !Number.isFinite(parsedValue) || parsedValue <= 0) {
            return response(400, null, "Nilai diskon harus angka yang valid", res);
        }
        if(parsedMax !== null){
            if (!Number.isFinite(parsedMax) || parsedMax < 0 || !Number.isFinite(parsedMax) || parsedMax <= 0) {
                return response(400, null, "Maks diskon harus angka yang valid", res);
            }
        }
        if (discount_type === 'percent' && parsedValue > 100) {
            return response(400, null, "Persentase diskon tidak boleh diatas 100", res);
        }
        if (banner_url !== null && String(banner_url).trim() !== '' && !isSafeHttpOrRelativeUrl(String(banner_url))) {
            return response(400, null, "URL banner promo tidak valid", res);
        }

        let gameRows = [];
        if (gameId !== null) {
            [gameRows] = await db.execute(
                'SELECT id_game FROM games WHERE id_game = ? LIMIT 1',
                [gameId]
            );
        }
        if(gameId !== null && gameRows.length === 0){
            return response(400, null, "Game tidak ditemukan. Periksa id game dengan benar!", res);
        }

        const [result] = await db.execute(
            `INSERT INTO promos (
                id_game, code, description, discount_type, discount_value,
                max_discount, min_purchase, quota, used_count, start_at, end_at, is_active, banner_url
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
             [
                gameId,
                code.trim().toUpperCase().slice(0, 30),
                description ? String(description).slice(0, 255) : null,
                discount_type,
                parsedValue,
                parsedMax,
                Math.max(0.00, parseFloat(min_purchase, 10) || 0),
                parsedQuota,
                Math.max(0, parseInt(used_count, 10) || 0),
                parsedStart,
                parsedEnd,
                Number(is_active) === 0 ? 0 : 1,
                banner_url && String(banner_url).trim() ? String(banner_url).trim().slice(0, 500) : null
            ]
        );

        return response(201, { id_promo: result.insertId }, "Promo berhasil ditambahkan", res);
    } catch (error) {
        if(error.code === 'ER_DUP_ENTRY'){
            return response(400, null, 'Kode Promo sudah ada', res);
        }
        console.log('Admin create promo error: ', error.message);
        return response(500, null, 'Gagal menambahkan promo', res);
    }
})

// UPDATE PROMO
router.patch('/promos/:id', checkOrigin, async(req, res)=>{
    try {
        const promoId = Number(req.params.id);
        if (!Number.isInteger(promoId) || promoId <= 0) {
            return response(400, null, 'ID promo tidak valid', res);
        }

        const [existingRows] = await db.execute(
            'SELECT discount_type, discount_value, start_at, end_at FROM promos WHERE id_promo = ? LIMIT 1',
            [promoId]
        );
        if (existingRows.length === 0) {
            return response(404, null, "Promo tidak ditemukan", res);
        }
        const existingPromo = existingRows[0];

        const updates = [];
        const params = [];
        const body = req.body || {};

        let effectiveType = existingPromo.discount_type;
        let effectiveValue = Number(existingPromo.discount_value);
        let effectiveStart = new Date(existingPromo.start_at);
        let effectiveEnd = new Date(existingPromo.end_at);
        
        if(Object.hasOwn(body, 'code')){
            const cleanCode = String(body.code || '').trim().toUpperCase();
            if(!cleanCode) return response(400, null, "Kode Promo tidak boleh kosong", res);
            updates.push('code = ?');
            params.push(cleanCode.slice(0, 30));
        }
        if(Object.hasOwn(body, 'description')){
            const description = body.description !== null ? String(body.description) : null;
            updates.push('description = ?');
            params.push(description !== null ? description.slice(0, 255) : null);
        }
        if(Object.hasOwn(body, 'discount_type')){
            const cleanType = String(body.discount_type || '').trim();
            if (cleanType !== 'fixed' && cleanType !== 'percent' || !cleanType) {
                return response(400, null, 'Tipe diskon harus <fixed> atau <percent>', res);
            }
            effectiveType = cleanType;
            updates.push('discount_type = ?');
            params.push(cleanType);
        }
        if(Object.hasOwn(body, 'discount_value')){
            const parsedValue = Number(body.discount_value);
            if (!Number.isFinite(parsedValue) || parsedValue <= 0) {
                return response(400, null, "Nilai diskon tidak valid", res);
            }
            effectiveValue = parsedValue;
            updates.push('discount_value = ?');
            params.push(parsedValue);
        }
        if (effectiveType === 'percent' && effectiveValue > 100) {
            return response(400, null, "Persentase diskon tidak boleh diatas 100", res);
        }
        if(Object.hasOwn(body, 'max_discount')){
            const rawMax = body.max_discount;
            const isEmptyMax = rawMax === null || rawMax === undefined || String(rawMax).trim() === '';
            const parsedMax = isEmptyMax ? null : Number(rawMax);
            if (parsedMax !== null && (!Number.isFinite(parsedMax) || parsedMax <= 0)) {
                return response(400, null, "Maks diskon tidak valid", res);
            }
            updates.push('max_discount = ?');
            params.push(parsedMax);
        }
        if(Object.hasOwn(body, 'min_purchase')){
            const parsedMin = Number(body.min_purchase);
            if (!Number.isFinite(parsedMin) || parsedMin < 0) {
                return response(400, null, "Min pembelian tidak valid", res);
            }
            updates.push('min_purchase = ?');
            params.push(parsedMin);
        }
        if(Object.hasOwn(body, 'quota')){
            const rawQuota = body.quota;
            const isEmptyQuota = rawQuota === null || rawQuota === undefined || String(rawQuota).trim() === '';
            if (isEmptyQuota) {
                updates.push('quota = ?');
                params.push(null);
            } else {
                const parsedQuota = Number(rawQuota);
                if (!Number.isInteger(parsedQuota) || parsedQuota < 1) {
                    return response(400, null, "Kuota harus berupa bilangan bulat minimal 1 atau dikosongkan", res);
                }
                updates.push('quota = ?');
                params.push(parsedQuota);
            }
        }
        if(Object.hasOwn(body, 'used_count')){
            updates.push('used_count = ?');
            params.push(Math.max(0, parseInt(body.used_count, 10) || 0));
        }
        if(Object.hasOwn(body, 'start_at')){
            const parsedStart = new Date(body.start_at);
            if (Number.isNaN(parsedStart.getTime())) {
                return response(400, null, "Format tanggal tidak valid!", res);
            }
            effectiveStart = parsedStart;
            updates.push('start_at = ?');
            params.push(parsedStart);
        }
        if(Object.hasOwn(body, 'end_at')){
            const parsedEnd = new Date(body.end_at);
            if (Number.isNaN(parsedEnd.getTime())) {
                return response(400, null, "Format tanggal tidak valid!", res);
            }
            effectiveEnd = parsedEnd;
            updates.push('end_at = ?');
            params.push(parsedEnd);
        }
        if (effectiveEnd <= effectiveStart) {
            return response(400, null, "Tgl berakhir harus diatas tgl mulai", res);
        }
        if (Object.hasOwn(body, 'is_active')) {
            updates.push('is_active = ?');
            params.push(Number(body.is_active) ? 1 : 0);
        }
        if (Object.hasOwn(body, 'banner_url')) {
            const cleanBanner = body.banner_url !== null && body.banner_url !== undefined ? String(body.banner_url).trim() : '';
            if (cleanBanner && !isSafeHttpOrRelativeUrl(cleanBanner)) {
                return response(400, null, "URL banner promo tidak valid", res);
            }
            updates.push('banner_url = ?');
            params.push(cleanBanner ? cleanBanner.slice(0, 500) : null);
        }
        
        if (updates.length === 0) {
            return response(400, null, "Tidak ada data yang diperbarui", res);
        }

        params.push(promoId);
        const [result] = await db.execute(
            `UPDATE promos SET ${updates.join(', ')} WHERE id_promo = ?`,
            params
        );

        if (result.affectedRows === 0) {
            return response(404, null, "Promo tidak ditemukan", res);
        }


        return response(200, { id_promo: promoId }, "Promo berhasil diperbarui", res);
    } catch (error) {
        if (error.code === 'ER_DUP_ENTRY') {
            return response(409, null, "Gagal update promo karna kode promo telah ada", res);
        }
        console.error("Admin update promos error:", error.message);
        return response(500, null, "Gagal memperbarui promo", res);
    }
})

// HAPUS PROMO
router.delete('/promos/:id', checkOrigin, async(req,res)=>{
    try {
        const promoId = Number(req.params.id)
        if (!promoId || !Number.isFinite(promoId) || !Number.isInteger(promoId) || promoId <= 0) {
            return response(400, null, 'Invalid ID Promo', res);
        }
        const [result] = await db.execute(
            'DELETE FROM promos WHERE id_promo = ?',
            [promoId]
        );
        if (result.affectedRows === 0) {
            return response(404, null, 'Promo tidak ditemukan', res);
        }
        return response(200, null, 'Promo berhasil dihapus', res);
    } catch (error) {
        if (error.code === 'ER_ROW_IS_REFERENCED_2') {
            return response(409, null, "Gagal menghapus promo karna terdapat foreign key di tabel lain", res);
        }
        console.error("Admin delete promo error:", error.message);
        return response(500, null, "Gagal menghapus promo", res);
    }
})

// DAFTAR KATEGORI PRODUK
router.get('/product-categories', async(req, res)=>{
    try {
        const { id_category } = req.query;
        const conditions = [];
        const params = [];

        if (id_category !== undefined && String(id_category).trim() !== '') {
            const parsedCategoryId = Number(id_category);
            if (!Number.isInteger(parsedCategoryId) || parsedCategoryId <= 0) {
                return response(400, null, "Filter id_category tidak valid", res);
            }
            conditions.push('pc.id_category = ?');
            params.push(parsedCategoryId);
        }
        
        const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
        
        const [rows] = await db.execute(
            `SELECT
                pc.id_category,
                pc.name,
                pc.sort_order,
                g.id_game,
                g.name AS game_name
            FROM product_categories pc
            INNER JOIN games g ON pc.id_game = g.id_game
            ${whereClause}
            ORDER BY g.id_game ASC, pc.sort_order DESC`,
            params
        );

        return response(200, rows, "Daftar Kategori Produk", res);
    } catch (error) {
        console.error("Admin get product categories error:", error.message);
        return response(500, null, "Gagal memuat daftar kategori produk", res);
    }    
})

//iki ditambah raja
async function findCategorySortOrderConflict(gameId, sortOrder, excludeCategoryId = null) {
    const params = [Number(gameId), Number(sortOrder)];
    let sql = 'SELECT id_category, name FROM product_categories WHERE id_game = ? AND sort_order = ?';
    if (excludeCategoryId !== null) {
        sql += ' AND id_category <> ?';
        params.push(Number(excludeCategoryId));
    }
    sql += ' LIMIT 1';
    const [rows] = await db.execute(sql, params);
    return rows[0] || null;
}

// UPDATE KATEGORI PRODUK
router.post('/product-categories', checkOrigin, async(req,res)=>{
    try {
        const {
            id_game,
            name,
            sort_order
        } = req.body || {};

        if (!Number.isInteger(Number(sort_order)) || !Number.isInteger(Number(id_game)) || !Number.isFinite(Number(id_game)) || !Number.isFinite(Number(sort_order))) {
            return response(400, null, "ID Game dan Sort order harus angka", res);
        }

        if (typeof name !== 'string' || !name.trim()) {
            return response(400, null, "Nama kategori wajib diisi", res);
        }
        if (Number(sort_order) <= 0) {
            return response(400, null, "Sort order harus angka postif", res);
        }
        if(Number(id_game) <= 0){
            return response(400, null, "Invalid ID Game", res)
        }

        const sql = "SELECT * FROM games WHERE id_game = ?"
        const [rows] = await db.execute(sql, [Number(id_game)])
        
        if (rows.length === 0) {
            return response(404, null, 'ID Games tidak ditemukan', res);
        }
        //iki pisan
        const conflict = await findCategorySortOrderConflict(id_game, sort_order);
        if (conflict) {
            return response(409, null, `Urutan tampil ${Number(sort_order)} sudah dipakai oleh kategori "${conflict.name}" pada game ini`, res);
        }

        const [result] = await db.execute('INSERT INTO product_categories (id_game, name, sort_order) VALUES (?, ?, ?)', 
            [
                Number(id_game), 
                name ? String(name).trim().slice(0, 50) : '',
                Number(sort_order)
            ]
        )

        return response(201, { id_product_categories: result.insertId }, "Kategori produk berhasil ditambahkan", res);
    } catch (error) {
        if (error.code === 'ER_DUP_ENTRY') {
            return response(409, null, 'Nama kategori sudah terpakai', res);
        }

        console.log('Admin create product categories error: ', error.message);
        return response(500, null, 'Gagal menambahkan kategori produk', res);
    }
})

// UPDATE kategori
router.patch('/product-categories/:id', checkOrigin, async(req, res)=>{
    try {
        const pcId = Number(req.params.id);
        if (!Number.isInteger(pcId) || pcId <= 0) {
            return response(400, null, 'ID kategori produk tidak valid', res);
        }
        //iki juga
        const [catRows] = await db.execute(
            'SELECT id_category, id_game FROM product_categories WHERE id_category = ? LIMIT 1',
            [pcId]
        );
        if (catRows.length === 0) {
            return response(404, null, "Kategori produk tidak ditemukan", res);
        }

        const updates = [];
        const params = [];
        const body = req.body || {};
        
        if(Object.hasOwn(body, 'name')){
            const name = body.name !== null ? String(body.name).trim() : null;
            if (!name) {
                return response(400, null, "Nama kategori produk wajib diisi", res);
            }
            updates.push('name = ?');
            params.push(name.slice(0, 50));
        }
        if(Object.hasOwn(body, 'sort_order')){
            const parsedSort = Number(body.sort_order);
            if (parsedSort <= 0 || !Number.isInteger(parsedSort)) {
                return response(400, null, "Invalid sort order", res);
            }
            //else tak hapus tak ganti iki
            const conflict = await findCategorySortOrderConflict(catRows[0].id_game, parsedSort, pcId);
            if (conflict) {
                return response(409, null, `Urutan tampil ${parsedSort} sudah dipakai oleh kategori "${conflict.name}" pada game ini`, res);
            }
            updates.push('sort_order = ?');
            params.push(parsedSort);
        }

        if (updates.length === 0) {
            return response(400, null, "Tidak ada data yang diperbarui", res);
        }
        
        params.push(pcId);
        const [result] = await db.execute(
            `UPDATE product_categories SET ${updates.join(', ')} WHERE id_category = ?`,
            params
        );

        if (result.affectedRows === 0) {
            return response(404, null, "Kategori produk tidak ditemukan", res);
        }

        return response(200, { id_product_categories: pcId }, "Kategori Produk berhasil diperbarui", res);
    } catch (error) {
        if (error.code === 'ER_DUP_ENTRY') {
            return response(409, null, 'Nama Kategori telah digunakan', res);
        }
        console.error("Admin update product categories error:", error.message);
        return response(500, null, "Gagal memperbarui kategori produk", res);
    }
})

// HAPUS KATEGORI PRODUK
router.delete('/product-categories/:id', checkOrigin, async(req,res)=>{
    try {
        const pcId = Number(req.params.id)
        if (!Number.isInteger(pcId) || pcId <= 0) {
            return response(400, null, "ID Kategori produk tidak valid", res);
        }

        const [result] = await db.execute(
            'DELETE FROM product_categories WHERE id_category = ?',
            [pcId]
        );
        if (result.affectedRows === 0) {
            return response(404, null, 'Kategori produk tidak ditemukan', res);
        }
        return response(200, null, 'Kategori produk berhasil dihapus', res);
    } catch (error) {
        if (error.code === 'ER_ROW_IS_REFERENCED_2') {
            return response(409, null, "Gagal menghapus kategori produk karna terdapat foreign key di tabel lain", res);
        }
        console.error("Admin delete product categories error:", error.message);
        return response(500, null, "Gagal menghapus kategori produk", res);
    }
})

module.exports = router;