// tambahan muaz
const router = require('express').Router();
const response = require('../utils');
const db = require('../connection');

// Mengambil banner promo dan banner game untuk carousel landing page
router.get('/banners', async (req, res) => {
    try {
        // Mengambil maksimal 2 banner promo yang masih aktif
        const [promos] = await db.execute(`
            SELECT
                p.id_promo,
                p.id_game,
                p.code,
                p.banner_url
            FROM promos p
            WHERE p.is_active = 1
                AND p.banner_url IS NOT NULL
                AND p.banner_url <> ''
                AND NOW() BETWEEN p.start_at AND p.end_at
                AND (p.quota IS NULL OR p.used_count < p.quota)
            ORDER BY p.id_promo ASC
            LIMIT 2
        `);

        // Mengambil maksimal 2 banner game
        const [games] = await db.execute(`
            SELECT
                id_game,
                name,
                banner_url
            FROM games
            WHERE is_active = 1
                AND banner_url IS NOT NULL
                AND banner_url <> ''
            ORDER BY id_game ASC
            LIMIT 2
        `);

        // Menggabungkan banner promo dan banner game
        const banners = [
            ...promos.map(promo => ({
                type: 'promo',
                image_url: promo.banner_url,
                title: promo.code,
                link: promo.id_game
                    ? `/games.html?id=${promo.id_game}`
                    : '/landing.html#games'
            })),

            ...games.map(game => ({
                type: 'game',
                image_url: game.banner_url,
                title: game.name,
                link: `/games.html?id=${game.id_game}`
            }))
        ];

        return response(200, banners, 'Banner landing page', res);

    } catch (err) {
        console.error('Landing banners error:', err.message);
        return response(500, null, 'Gagal memuat banner landing page', res);
    }
});

module.exports = router;
