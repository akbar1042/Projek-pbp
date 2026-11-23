const express = require('express');
const cors = require('cors');
const path = require('path');
const db = require('./connection');
const response = require('./response');
const app = express();
const rupiah = require('./formatRupiah');
const FRONTEND = "http://127.0.0.1:3000";

app.use(express.json());
app.use(cors());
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
                                                products.is_active AS isAktifproduk
                                            FROM product_categories
                                            INNER JOIN games
                                            	ON product_categories.id_game = games.id_game 
                                            INNER JOIN products
                                            	on product_categories.id_category = products.id_category
                                            WHERE games.slug = 'mobile-legends' AND products.is_active = 1
                                            ORDER BY product_categories.sort_order DESC, products.sort_order ASC;`, [slug]
                                        );
        const hasil = []

        if(kategori.length === 0){
            return response(404, '', 'Game atau kategori tidak ditemukan', res);
        }

        for (const product of kategori){
            hasil.push({
                nama_game: product.nama_game,
                nama_category: product.nama_kategori,
                nama_produk: product.nama_produk,
                sku_code: product.sku_code,
                base_amount: product.base_amount,
                bonus_amount: product.bonus_amount,
                harga: product.price
            })
        }
        response(200, hasil, "Products", res);

    }catch (err){
        response(500, '', err.message, res);
    }
})

app.listen(PORT, ()=>{
    console.log(`Server berjalan di http://localhost:${PORT}`);
})