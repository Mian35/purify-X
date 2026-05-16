// const redis = require("redis")

// const redisClient = redis.createClient({
//     url: process.env.REDIS_URL // Use environment variable or default URL
// });

// redisClient.on('connect', () => {
//     console.log('Connected to Redis');
// });

// redisClient.on('error', (err) => {
//     console.error('Redis error:', err);
// });

// // Connect to Redis
// (async () => {
//     try {
//         await redisClient.connect();
//     } catch (error) {
//         console.log('Error connecting to Redis:', error);
//     }
// })();
// module.exports = redisClient