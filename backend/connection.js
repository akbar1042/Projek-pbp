<<<<<<< HEAD
const mysql = require('mysql2/promise');
const db = mysql.createPool({
    host: 'localhost',
    user: 'root',
    password: '',
    database: 'imtfpedia',
    // ssl: { rejectUnauthorized: true }
})

=======
const mysql = require('mysql2/promise');
const db = mysql.createPool({
    host: 'localhost',
    user: 'root',
    password: '',
    database: 'imtfpedia',
    // ssl: { rejectUnauthorized: true }
})

>>>>>>> 95bc5e834597354f47719c88ec7515f73dd1e90e
module.exports = db;