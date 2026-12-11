const mysql = require('mysql2/promise');
const db = mysql.createPool({
    host: 'localhost',
    user: 'root',
    password: '',
    database: 'imtfpedia',
    // ssl: { rejectUnauthorized: true }
})

module.exports = db;