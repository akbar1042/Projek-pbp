const express = require('express');
const cors = require('cors');
const app = express();
const gamesRouter = require('./router/games');
const paymentMethodRouter = require('./router/paymentMethod');
const midtransRouter = require('./router/midtrans');
const path = require('path');
app.use(express.static(path.join(__dirname, '../public')));


app.use(express.json());
app.use(cors());
PORT = 3000;

app.use('/api/games', gamesRouter);
app.use('/api/paymentMethod', paymentMethodRouter);
app.use('/api/midtrans', midtransRouter);


app.listen(PORT, () => {
    console.log(`Server berjalan di http://localhost:${PORT}`);
})
