const { pool } = require('../config/database');
const asyncHandler = require('../utils/asyncHandler');

// @desc    Get all activity logs
// @route   GET /api/activity-logs
// @access  Private (Admin)
exports.getActivityLogs = asyncHandler(async (req, res) => {
    const { limit = 50, offset = 0, action, employee_id } = req.query;

    let query = `
        SELECT
            al.id,
            al.employee_id,
            al.action,
            al.description,
            al.ip_address,
            al.created_at,
            e.first_name,
            e.last_name,
            e.email
        FROM activity_logs al
        LEFT JOIN employees e ON al.employee_id = e.id
        WHERE 1=1
    `;

    const params = [];

    if (action) {
        query += ` AND al.action LIKE ?`;
        params.push(`%${action}%`);
    }

    if (employee_id) {
        query += ` AND al.employee_id = ?`;
        params.push(employee_id);
    }

    query += ` ORDER BY al.created_at DESC LIMIT ? OFFSET ?`;
    params.push(parseInt(limit), parseInt(offset));

    const [rows] = await pool.query(query, params);

    // Get total count
    let countQuery = 'SELECT COUNT(*) as count FROM activity_logs WHERE 1=1';
    const countParams = [];

    if (action) {
        countQuery += ` AND action LIKE ?`;
        countParams.push(`%${action}%`);
    }

    if (employee_id) {
        countQuery += ` AND employee_id = ?`;
        countParams.push(employee_id);
    }

    const [countRows] = await pool.query(countQuery, countParams);
    const totalCount = parseInt(countRows[0].count);

    res.status(200).json({
        success: true,
        data: rows,
        pagination: {
            total: totalCount,
            limit: parseInt(limit),
            offset: parseInt(offset),
            hasMore: parseInt(offset) + parseInt(limit) < totalCount
        }
    });
});

// @desc    Get activity logs for current user
// @route   GET /api/activity-logs/me
// @access  Private
exports.getMyActivityLogs = asyncHandler(async (req, res) => {
    const { limit = 50, offset = 0 } = req.query;
    const employeeId = req.user.id;

    const [rows] = await pool.query(
        `SELECT id, employee_id, action, description, ip_address, created_at
         FROM activity_logs
         WHERE employee_id = ?
         ORDER BY created_at DESC
         LIMIT ? OFFSET ?`,
        [employeeId, parseInt(limit), parseInt(offset)]
    );

    const [countRows] = await pool.query(
        'SELECT COUNT(*) as count FROM activity_logs WHERE employee_id = ?',
        [employeeId]
    );
    const totalCount = parseInt(countRows[0].count);

    res.status(200).json({
        success: true,
        data: rows,
        pagination: {
            total: totalCount,
            limit: parseInt(limit),
            offset: parseInt(offset),
            hasMore: parseInt(offset) + parseInt(limit) < totalCount
        }
    });
});

// @desc    Create activity log
// @route   POST /api/activity-logs
// @access  Private
exports.createActivityLog = asyncHandler(async (req, res) => {
    const { employee_id, action, description, ip_address } = req.body;

    const [result] = await pool.query(
        `INSERT INTO activity_logs (employee_id, action, description, ip_address)
         VALUES (?, ?, ?, ?)`,
        [employee_id, action, description, ip_address]
    );

    // Fetch inserted row
    const [rows] = await pool.query(
        'SELECT * FROM activity_logs WHERE id = ?',
        [result.insertId]
    );

    res.status(201).json({
        success: true,
        data: rows[0]
    });
});

// @desc    Delete old activity logs
// @route   DELETE /api/activity-logs/cleanup
// @access  Private (Admin)
exports.cleanupOldLogs = asyncHandler(async (req, res) => {
    const { days = 90 } = req.query;

    const [result] = await pool.query(
        `DELETE FROM activity_logs
         WHERE created_at < NOW() - INTERVAL ? DAY`,
        [parseInt(days)]
    );

    res.status(200).json({
        success: true,
        message: `Deleted ${result.affectedRows} old activity logs`,
        deletedCount: result.affectedRows
    });
});
