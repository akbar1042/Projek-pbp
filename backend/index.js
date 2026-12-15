const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '.env') });

const REQUIRED_SECRETS = [
    'ACCESS_TOKEN',
    'REFRESH_TOKEN',
    'MIDTRANS_SERVER_KEY',
    'MIDTRANS_CLIENT_KEY',
];
const missingSecrets = REQUIRED_SECRETS.filter((key) => !process.env[key] || !String(process.env[key]).trim());
if (missingSecrets.length > 0) {
    const msg = `Environment variable wajib belum diisi: ${missingSecrets.join(', ')}`;
    if (process.env.IS_PRODUCTION === 'true') {
        console.error(`[FATAL] ${msg}`);
        process.exit(1);
    } else {
        console.warn(`[WARN] ${msg}`);
    }
}

const express = require('express');
const cors = require('cors');
const cookieParser = require('cookie-parser');

const response = require('./utils');
const { getAllowedOrigins, securityHeaders } = require('./middleware');
const gamesRouter = require('./router/games');
const paymentMethodRouter = require('./router/paymentMethod');
const midtransRouter = require('./router/midtrans');
const usersRouter = require('./router/user');
const adminRouter = require('./router/admin');
const landingRouter = require('./router/landing');

const app = express();
const PORT = process.env.PORT || 3000;

app.disable('x-powered-by');

const rawTrustProxyEnv = process.env.TRUST_PROXY;
const rawTrustProxy = (
    rawTrustProxyEnv !== undefined && String(rawTrustProxyEnv).trim() !== ''
        ? String(rawTrustProxyEnv)
        : (process.env.VERCEL === '1' ? '1' : '0')
).trim().toLowerCase();
if (rawTrustProxy === 'true') {
    app.set('trust proxy', true);
} else if (/^\d+$/.test(rawTrustProxy) && Number(rawTrustProxy) > 0) {
    app.set('trust proxy', Number(rawTrustProxy));
} else {
    app.set('trust proxy', false);
}

app.use(securityHeaders);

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
app.use(express.json({ limit: '100kb' }));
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

app.use((err, req, res, next) => {
    if (!err) return next();
    if (err.message === 'Origin tidak diizinkan oleh CORS') {
        return response(403, null, 'Origin tidak diizinkan', res);
    }
    if (err.type === 'entity.parse.failed' || err instanceof SyntaxError) {
        return response(400, null, 'Format JSON tidak valid', res);
    }
    console.error('Unhandled error:', err);
    return response(500, null, 'Terjadi kesalahan di server', res);
});

if (require.main === module) {
    app.listen(PORT, () => {
        console.log(`Server berjalan di http://localhost:${PORT}`);
    });
}

module.exports = app;
