const response = require('./utils');
const jwt = require('jsonwebtoken');
const db = require('./connection');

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

    if (process.env.CORS_ORIGIN) {
        process.env.CORS_ORIGIN.split(',').forEach((item) => {
            const clean = normalizeOrigin(item);
            if (clean) origins.add(clean);
        });
    }

    if (process.env.VERCEL_URL) {
        const host = normalizeOrigin(process.env.VERCEL_URL).replace(/^https?:\/\//i, '');
        if (host) origins.add(`https://${host}`);
    }

    if (process.env.VERCEL_PROJECT_PRODUCTION_URL) {
        const prodHost = normalizeOrigin(process.env.VERCEL_PROJECT_PRODUCTION_URL).replace(/^https?:\/\//i, '');
        if (prodHost) origins.add(`https://${prodHost}`);
    }

    return Array.from(origins);
}

function securityHeaders(req, res, next) {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader(
        'Content-Security-Policy',
        "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://cdn.jsdelivr.net; font-src 'self' https://fonts.gstatic.com https://cdn.jsdelivr.net data:; img-src 'self' https: data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'"
    );

    if (process.env.IS_PRODUCTION === 'true') {
        res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }

    return next();
}

function isSafeHttpOrRelativeUrl(rawUrl, { allowRelative = true } = {}) {
    if (typeof rawUrl !== 'string') return false;
    const trimmed = rawUrl.trim();
    if (!trimmed) return false;

    if (allowRelative && trimmed.startsWith('/')) {
        return !trimmed.startsWith('//') && !trimmed.startsWith('/\\');
    }

    try {
        const parsed = new URL(trimmed);
        return parsed.protocol === 'https:' || parsed.protocol === 'http:';
    } catch {
        return false;
    }
}

const verifyAuth = async (req, res, next) => {
    const token = req.cookies?.accessToken;
    if (!token) {
        return response(401, null, "Akses ditolak, token tidak ditemukan", res);
    }

    let verified;
    try {
        verified = jwt.verify(token, process.env.ACCESS_TOKEN);
    } catch {
        return response(401, null, "Access token tidak valid atau telah kadaluarsa", res);
    }

    try {
        const [rows] = await db.execute(
            'SELECT id_user, role FROM users WHERE id_user = ? LIMIT 1',
            [verified.id_user]
        );
        if (rows.length === 0) {
            return response(401, null, "Pengguna tidak ditemukan atau sesi tidak valid", res);
        }
        req.user = {
            id_user: rows[0].id_user,
            role: rows[0].role,
        };
        return next();
    } catch (error) {
        console.error("Verify auth DB error:", error.message);
        return response(500, null, "Terjadi kesalahan di server", res);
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
    if (req.headers['sec-fetch-site'] === 'cross-site') {
        return response(403, null, "Origin tidak diizinkan", res);
    }

    const host = req.get('host');
    const requestOrigin = host ? `${req.protocol}://${host}` : '';
    const allowedOrigins = getAllowedOrigins();

    const origin = req.headers.origin;
    if (origin) {
        const normalizedOrigin = normalizeOrigin(origin);
        if (normalizedOrigin === requestOrigin || allowedOrigins.includes(normalizedOrigin)) {
            return next();
        }
        return response(403, null, "Origin tidak diizinkan", res);
    }

    const referer = req.headers.referer;
    if (referer) {
        try {
            const refererOrigin = normalizeOrigin(new URL(referer).origin);
            if (refererOrigin === requestOrigin || allowedOrigins.includes(refererOrigin)) {
                return next();
            }
        } catch {
            // Referer tidak valid
        }
        return response(403, null, "Origin tidak diizinkan", res);
    }

    return next();
};

function createRateLimiter({
    windowMs = 15 * 60 * 1000,
    max = 20,
    message = "Terlalu banyak percobaan, coba lagi nanti",
} = {}) {
    const hits = new Map();
    let lastCleanup = 0;

    return (req, res, next) => {
        const now = Date.now();
        const key = req.ip || req.socket?.remoteAddress || 'unknown';

        if (hits.size > 500 && now - lastCleanup > 60_000) {
            lastCleanup = now;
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
    securityHeaders,
    isSafeHttpOrRelativeUrl,
    verifyAuth,
    optionalAuth,
    authorizeRole,
    checkOrigin,
    createRateLimiter,
};
