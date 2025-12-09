const bcrypt = require('bcryptjs');
const { pool } = require('../config/database');
const generateToken = require('../utils/generateToken');
const jwt = require('jsonwebtoken');
const asyncHandler = require('../utils/asyncHandler');

// @desc    Register new user
// @route   POST /api/auth/register
// @access  Public
exports.register = asyncHandler(async (req, res) => {
    const {
        first_name,
        last_name,
        email,
        password,
        phone,
        job_title,
        department_id,
        employment_type
    } = req.body;

    // Check if user already exists
    const [userExists] = await pool.query(
        'SELECT id FROM employees WHERE email = ?',
        [email]
    );

    if (userExists.length > 0) {
        return res.status(400).json({
            success: false,
            message: 'User with this email already exists'
        });
    }

    // Hash password
    const hashedPassword = await bcrypt.hash(password, 10);

    // Generate employee ID
    const [lastEmployee] = await pool.query(
        'SELECT employee_id FROM employees ORDER BY id DESC LIMIT 1'
    );

    let newEmployeeId = 'EMP-001';
    if (lastEmployee.length > 0) {
        const lastId = parseInt(lastEmployee[0].employee_id.split('-')[1]);
        newEmployeeId = `EMP-${String(lastId + 1).padStart(3, '0')}`;
    }

    // Create user
    const [result] = await pool.query(
        `INSERT INTO employees (
            employee_id, first_name, last_name, email, password, phone,
            job_title, department_id, employment_type, start_date, status, role
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_DATE, 'active', 'employee')`,
        [newEmployeeId, first_name, last_name, email, hashedPassword, phone, job_title, department_id, employment_type]
    );

    const insertId = result.insertId;

    // Fetch the new user
    const [newUser] = await pool.query(
        'SELECT id, employee_id, first_name, last_name, email, role FROM employees WHERE id = ?',
        [insertId]
    );

    const user = newUser[0];

    // Generate token
    const token = generateToken(user.id);

    res.status(201).json({
        success: true,
        message: 'User registered successfully',
        data: { user, token }
    });
});

// @desc    Login user
// @route   POST /api/auth/login
// @access  Public
exports.login = asyncHandler(async (req, res) => {
    const { email, password } = req.body;

    if (!email || !password) {
        return res.status(400).json({
            success: false,
            message: 'Please provide email and password'
        });
    }

    const [rows] = await pool.query(
        `SELECT e.*, d.name as department_name
         FROM employees e
         LEFT JOIN departments d ON e.department_id = d.id
         WHERE e.email = ?`,
        [email]
    );

    if (rows.length === 0) {
        return res.status(401).json({
            success: false,
            message: 'Invalid credentials'
        });
    }

    const user = rows[0];

    if (user.status === 'inactive') {
        return res.status(401).json({
            success: false,
            message: 'Your account has been deactivated. Please contact HR.'
        });
    }

    const isPasswordMatch = await bcrypt.compare(password, user.password);
    if (!isPasswordMatch) {
        return res.status(401).json({
            success: false,
            message: 'Invalid credentials'
        });
    }

    delete user.password;

    // Generate access token (shorter-lived)
    const accessToken = generateToken(user.id);

    // Generate refresh token (longer-lived)
    const refreshSecret = process.env.REFRESH_SECRET || process.env.JWT_SECRET;
    const refreshExpire = process.env.REFRESH_EXPIRE || '30d';
    const refreshToken = jwt.sign({ id: user.id }, refreshSecret, { expiresIn: refreshExpire });

    // Store refresh token in DB with expiry
    let expiresAt = null;
    try {
        const decoded = jwt.decode(refreshToken);
        if (decoded && decoded.exp) {
            // exp is in seconds since epoch
            expiresAt = new Date(decoded.exp * 1000);
            console.log({ expiresAt })
        }
    } catch (e) {
        // ignore
    }

    try {
        await pool.query(
            'INSERT INTO refresh_tokens (employee_id, token, expires_at) VALUES (?, ?, ?)',
            [user.id, refreshToken, expiresAt]
        );
    } catch (err) {
        // ignore duplicate refresh token entries or other insert errors
        console.warn('Warning: could not persist refresh token', err.message || err);
    }

    await pool.query(
        'INSERT INTO activity_logs (employee_id, action, description, ip_address) VALUES (?, ?, ?, ?)',
        [user.id, 'LOGIN', `${user.first_name} ${user.last_name} logged in`, req.ip]
    );

    res.status(200).json({
        success: true,
        message: 'Login successful',
        data: { user, accessToken, refreshToken }
    });
});

// @desc    Refresh access token
// @route   POST /api/auth/refresh
// @access  Public (requires valid refresh token)
exports.refresh = asyncHandler(async (req, res) => {
    const { refreshToken } = req.body;
    if (!refreshToken) {
        return res.status(400).json({ success: false, message: 'Refresh token required' });
    }
    const [rows] = await pool.query('SELECT * FROM refresh_tokens WHERE token = ? AND revoked = 0', [refreshToken]);
    if (rows.length === 0) {
        return res.status(401).json({ success: false, message: 'Invalid refresh token' });
    }

    const tokenRow = rows[0];

    const refreshSecret = process.env.REFRESH_SECRET || process.env.JWT_SECRET;
    if (tokenRow.expires_at && new Date(tokenRow.expires_at) < new Date()) {
        try {
            await pool.query('UPDATE refresh_tokens SET revoked = 1 WHERE id = ?', [tokenRow.id]);
        } catch (e) {
            console.warn('Warning: failed to revoke expired refresh token', e.message || e);
        }
        return res.status(401).json({ success: false, message: 'Refresh token expired' });
    }

    try {
        const payload = jwt.verify(refreshToken, refreshSecret);
        const userId = payload.id;

        if (Number(tokenRow.employee_id) !== Number(userId)) {
            return res.status(401).json({ success: false, message: 'Invalid refresh token (mismatch)' });
        }

        const accessToken = generateToken(userId);

        res.status(200).json({ success: true, data: { accessToken } });
    } catch (err) {
        return res.status(401).json({ success: false, message: 'Invalid or expired refresh token' });
    }
});

// @desc    Get current logged in user
// @route   GET /api/auth/me
// @access  Private
exports.getMe = asyncHandler(async (req, res) => {
    const [rows] = await pool.query(
        `SELECT e.*, d.name as department_name, d.color as department_color
         FROM employees e
         LEFT JOIN departments d ON e.department_id = d.id
         WHERE e.id = ?`,
        [req.user.id]
    );

    res.status(200).json({
        success: true,
        data: rows[0]
    });
});

// @desc    Logout user
// @route   POST /api/auth/logout
// @access  Private
exports.logout = asyncHandler(async (req, res) => {
    await pool.query(
        'INSERT INTO activity_logs (employee_id, action, description, ip_address) VALUES (?, ?, ?, ?)',
        [req.user.id, 'LOGOUT', `${req.user.first_name} ${req.user.last_name} logged out`, req.ip]
    );

    try {
        await pool.query('UPDATE refresh_tokens SET revoked = 1 WHERE employee_id = ?', [req.user.id]);
    } catch (err) {
        console.warn('Warning: could not revoke refresh tokens for user', req.user.id, err.message || err);
    }

    res.status(200).json({
        success: true,
        message: 'Logged out successfully'
    });
});

// @desc    Update password
// @route   PUT /api/auth/updatepassword
// @access  Private
exports.updatePassword = asyncHandler(async (req, res) => {
    const { currentPassword, newPassword } = req.body;

    if (!currentPassword || !newPassword) {
        return res.status(400).json({
            success: false,
            message: 'Please provide current and new password'
        });
    }

    const [rows] = await pool.query(
        'SELECT password FROM employees WHERE id = ?',
        [req.user.id]
    );

    const user = rows[0];
    const isMatch = await bcrypt.compare(currentPassword, user.password);

    if (!isMatch) {
        return res.status(401).json({
            success: false,
            message: 'Current password is incorrect'
        });
    }

    const hashedPassword = await bcrypt.hash(newPassword, 10);

    await pool.query(
        'UPDATE employees SET password = ? WHERE id = ?',
        [hashedPassword, req.user.id]
    );

    await pool.query(
        'INSERT INTO activity_logs (employee_id, action, description) VALUES (?, ?, ?)',
        [req.user.id, 'PASSWORD_CHANGE', 'User changed password']
    );

    res.status(200).json({
        success: true,
        message: 'Password updated successfully'
    });
});
