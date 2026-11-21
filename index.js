const express = require('express');
const db = require('./connection');
const response = require('./response');
const app = express();
const rupiah = require('./formatRupiah');

app.use(express.json());
PORT = 3000;

app.get('/game', async (req, res)=>{
    try{
        const [fields] = await db.execute('SELECT * FROM games');
    
        console.log('Datas: ', fields);
        response(201, fields, "Tabel games", res);
    }catch(err){
        response(500, '', err.message, res);
    }
})

app.get('/landing', async (req,res)=>{
    try{
        const [games] = await db.execute('SELECT * FROM games ORDER BY id_game DESC');
        response(200, games, "Data games", res);
    }catch(error){
        response(500, '', error.message, res);
    }
})

app.get('/game/product/:id', async (req,res)=>{
    try{
        const {id} = req.params;
        const [kategori] = await db.execute(`SELECT id_category, name FROM product_categories WHERE id_game = ${id} ORDER BY sort_order DESC`);
        const hasil = []

        for (const product of kategori){
            const [products]= await db.execute('SELECT id_product, name, price FROM products WHERE id_category = ?', [product.id_category]);
            hasil.push({
                id_category: product.id_category,
                name: product.name,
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