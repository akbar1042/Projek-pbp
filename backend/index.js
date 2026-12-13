const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '.env') });

const express = require('express');
const cors = require('cors');
const cookieParser = require('cookie-parser');

const { getAllowedOrigins } = require('./middleware');
const gamesRouter = require('./router/games');
const paymentMethodRouter = require('./router/paymentMethod');
const midtransRouter = require('./router/midtrans');
const usersRouter = require('./router/user');
const adminRouter = require('./router/admin');
const landingRouter = require('./router/landing');
const app = express();
const PORT = process.env.PORT || 3000;

app.set('trust proxy', 1);

const allowedOrigins = getAllowedOrigins();
app.use(cors({
    origin(origin, callback) {
        if (!origin) return callback(null, true);
        const cleanOrigin = origin.trim().replace(/\/+$/, '');
        if (allowedOrigins.includes(cleanOrigin)) {
            return callback(null, true);
        }
        return callback(new Error('Origin tidak diizinkan oleh CORS'));
    },
    credentials: true,
}));

app.use(cookieParser());
app.use(express.json());
app.use(express.static(path.join(__dirname, '../public')));

app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, '../public/landing.html'));
});

app.use('/api/games', gamesRouter);
app.use('/api/paymentMethod', paymentMethodRouter);
app.use('/api/midtrans', midtransRouter);
app.use('/api/users', usersRouter);
app.use('/api/admin', adminRouter);
app.use('/api/landing', landingRouter);

app.listen(PORT, () => {
    console.log(`Server berjalan di http://localhost:${PORT}`);
});
