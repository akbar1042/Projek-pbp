const response = (statusCode, data, message, res) => {
    res.status(statusCode).json([
        {
            payload: data,
            message: message,
        },
    ]);
};

module.exports = response;
