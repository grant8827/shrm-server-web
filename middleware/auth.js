const jwt = require('jsonwebtoken');
const pool = require('../db/pool');

module.exports = async (req, res, next) => {
  const token = req.header('x-auth-token') || req.header('Authorization')?.replace('Bearer ', '');

  if (!token) {
    return res.status(401).json({ success: false, message: 'No token, authorization denied' });
  }

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET || 'fallback_secret');

    const { rows } = await pool.query(
      'SELECT id, role, email, first_name, last_name, is_active FROM users WHERE id = $1',
      [decoded.user.id]
    );
    const user = rows[0];

    if (!user) {
      return res.status(401).json({ success: false, message: 'User not found, authorization denied' });
    }
    if (!user.is_active) {
      return res.status(401).json({ success: false, message: 'Account deactivated, authorization denied' });
    }

    req.user = {
      id: user.id,
      role: user.role,
      email: user.email,
      firstName: user.first_name,
      lastName: user.last_name
    };

    next();
  } catch (error) {
    console.error('Auth middleware error:', error);
    res.status(401).json({ success: false, message: 'Token is not valid' });
  }
};