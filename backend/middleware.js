const response = require('./utils');
const jwt = require('jsonwebtoken');

function normalizeOrigin(origin) {
    return String(origin || '').trim().replace(/\/+$/, '');
}

function getAllowedOrigins() {
    const port = process.env.PORT || 3000;
    const origins = new Set([
        `http://localhost:${port}`,
        `http://127.0.0.1:${port}`,
    ]);

    if (process.env.PUBLIC_BASE_URL) {
        origins.add(normalizeOrigin(process.env.PUBLIC_BASE_URL));
    }

    if (process.env.PUBLIC_BASE_URL) {
        process.env.PUBLIC_BASE_URL.split(',').forEach((item) => {
            const clean = normalizeOrigin(item);
            if (clean) origins.add(clean);
        });
    }

    return Array.from(origins);
}

const verifyAuth = (req, res, next) => {
    const token = req.cookies?.accessToken;
    if (!token) {
        return response(401, null, "Akses ditolak, token tidak ditemukan", res);
    }

    try {
        const verified = jwt.verify(token, process.env.ACCESS_TOKEN);
        req.user = {
            id_user: verified.id_user,
            role: verified.role,
        };
        return next();
    } catch (error) {
        return response(401, null, "Access token tidak valid atau telah kadaluarsa", res);
    }
};

const optionalAuth = (req, res, next) => {
    const token = req.cookies?.accessToken;
    if (!token) {
        req.user = null;
        return next();
    }

    try {
        const verified = jwt.verify(token, process.env.ACCESS_TOKEN);
        req.user = {
            id_user: verified.id_user,
            role: verified.role,
        };
    } catch {
        req.user = null;
    }

    return next();
};

const authorizeRole = (...allowedRoles) => {
    return (req, res, next) => {
        if (!req.user || !allowedRoles.includes(req.user.role)) {
            return response(403, null, "Akses ditolak, tindakan tidak diizinkan", res);
        }
        return next();
    };
};

const checkOrigin = (req, res, next) => {
    const origin = req.headers.origin;
    if (!origin) {
        return next();
    }

    const normalizedOrigin = normalizeOrigin(origin);
    const host = req.get('host');
    const requestOrigin = host ? `${req.protocol}://${host}` : '';
    const allowedOrigins = getAllowedOrigins();

    if (normalizedOrigin === requestOrigin || allowedOrigins.includes(normalizedOrigin)) {
        return next();
    }

    return response(403, null, "Origin tidak diizinkan", res);
};

function createRateLimiter({
    windowMs = 15 * 60 * 1000,
    max = 20,
    message = "Terlalu banyak percobaan, coba lagi nanti",
} = {}) {
    const hits = new Map();

    return (req, res, next) => {
        const now = Date.now();
        const key = req.ip || req.socket?.remoteAddress || 'unknown';

        if (hits.size > 500) {
            for (const [entryKey, entryVal] of hits.entries()) {
                if (entryVal.resetAt <= now) {
                    hits.delete(entryKey);
                }
            }
        }

        const current = hits.get(key);
        if (!current || current.resetAt <= now) {
            hits.set(key, { count: 1, resetAt: now + windowMs });
            return next();
        }

        current.count += 1;
        if (current.count > max) {
            return response(429, null, message, res);
        }

        return next();
    };
}

module.exports = {
    getAllowedOrigins,
    verifyAuth,
    optionalAuth,
    authorizeRole,
    checkOrigin,
    createRateLimiter,
};
