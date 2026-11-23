const express = require('express');
const cors = require('cors');
const path = require('path');
const db = require('./connection');
const response = require('./response');
const app = express();
const rupiah = require('./formatRupiah');
const FRONTEND = "http://127.0.0.1:5500";

app.use(express.json());
app.use(cors({
    origin: FRONTEND,
}));
app.use(express.static(path.join(__dirname, '../frontend')));
PORT = 3000;

// fetch ke sini buat ambil daftar game pada db
app.get('/api/games', async (req, res)=>{
    try{
        const [fields] = await db.execute('SELECT id_game, name, publisher, thumbnail_url, slug, is_active FROM games');
        
        response(201, fields, "Tabel games", res);
    }catch(err){
        response(500, '', err.message, res);
    }
})

// membersihkan url 
app.get('/games/:slug', (req, res)=>{
    res.sendFile(path.join(__dirname, '../frontend/games.html'))
});

// fetch ke sini untuk mengambil produk game berdasarkan url params slug
app.get('/api/games/:slug', async (req,res)=>{
    try{
        const {slug} = req.params;
        const [kategori] = await db.execute(`
                                            SELECT 
                                                product_categories.id_category,
                                                product_categories.id_game,
                                                product_categories.name AS category_name, 
                                                games.id_game, 
                                                games.name AS games_name, 
                                                games.slug, 
                                                games.thumbnail_url
                                            FROM product_categories
                                            INNER JOIN games
                                                ON product_categories.id_game = games.id_game 
                                            WHERE games.slug = ?
                                            ORDER BY product_categories.sort_order DESC;`, [slug]
                                        );
        const hasil = []

        if(kategori.length === 0){
            return response(404, '', 'Game atau kategori tidak ditemukan', res);
        }

        for (const product of kategori){
            const [products]= await db.execute('SELECT id_product, name, price FROM products WHERE id_category = ?', [product.id_category]);
            hasil.push({
                id_category: product.id_category,
                name: product.category_name,
                product: products
            })
        }
        response(200, hasil, "Product", res);

    }catch (err){
        response(500, '', err.message, res);
    }
})

app.listen(PORT, ()=>{
    console.log(`Server berjalan di http://localhost:${PORT}`);
})
