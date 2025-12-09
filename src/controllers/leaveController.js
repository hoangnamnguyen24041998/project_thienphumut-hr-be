const { pool } = require('../config/database');
const asyncHandler = require('../utils/asyncHandler');

// @desc    Get all leave applications
// @route   GET /api/leaves
// @access  Private
exports.getLeaves = asyncHandler(async (req, res) => {
    const { status, employee_id, leave_type, page = 1, limit = 20 } = req.query;

    let query = `
        SELECT
            l.*,
            e.first_name,
            e.last_name,
            e.employee_id as employee_code,
            e.job_title,
            e.photo as employee_photo,
            d.name as department,
            a.first_name as approver_first_name,
            a.last_name as approver_last_name,
            a.photo as approver_photo
        FROM leave_applications l
        JOIN employees e ON l.employee_id = e.id
        LEFT JOIN departments d ON e.department_id = d.id
        LEFT JOIN employees a ON l.approved_by = a.id
        WHERE 1=1
    `;

    const queryParams = [];

    if (req.user.role === 'employee') {
        query += ` AND l.employee_id = ?`;
        queryParams.push(req.user.id);
    }

    if (status) {
        query += ` AND l.status = ?`;
        queryParams.push(status);
    }

    if (employee_id) {
        query += ` AND l.employee_id = ?`;
        queryParams.push(employee_id);
    }

    if (leave_type) {
        query += ` AND l.leave_type = ?`;
        queryParams.push(leave_type);
    }

    const [countResult] = await pool.query(`SELECT COUNT(*) as count FROM (${query}) as count_query`, queryParams);
    const total = countResult[0].count;

    query += ` ORDER BY l.created_at DESC LIMIT ? OFFSET ?`;
    queryParams.push(parseInt(limit), (page - 1) * limit);

    const [rows] = await pool.query(query, queryParams);

    res.status(200).json({
        success: true,
        count: rows.length,
        total,
        pages: Math.ceil(total / limit),
        currentPage: parseInt(page),
        data: rows
    });
});

// @desc    Get single leave application
exports.getLeave = asyncHandler(async (req, res) => {
    const { id } = req.params;

    const [rows] = await pool.query(`
        SELECT
            l.*,
            e.first_name,
            e.last_name,
            e.employee_id as employee_code,
            e.email,
            e.job_title,
            e.photo as employee_photo,
            d.name as department,
            a.first_name as approver_first_name,
            a.last_name as approver_last_name,
            a.photo as approver_photo
        FROM leave_applications l
        JOIN employees e ON l.employee_id = e.id
        LEFT JOIN departments d ON e.department_id = d.id
        LEFT JOIN employees a ON l.approved_by = a.id
        WHERE l.id = ?
    `, [id]);

    if (rows.length === 0) {
        return res.status(404).json({ success: false, message: 'Leave application not found' });
    }

    const leave = rows[0];
    if (req.user.role === 'employee' && leave.employee_id !== req.user.id) {
        return res.status(403).json({ success: false, message: 'Not authorized to view this leave application' });
    }

    res.status(200).json({ success: true, data: leave });
});

// @desc    Create leave application
exports.createLeave = asyncHandler(async (req, res) => {
    const { employee_id, leave_type, start_date, end_date, days, reason } = req.body;
    const targetEmployeeId = req.user.role === 'employee' ? req.user.id : employee_id;

    if (!targetEmployeeId) {
        return res.status(400).json({ success: false, message: 'Employee ID is required' });
    }

    const [overlapCheck] = await pool.query(`
        SELECT id FROM leave_applications
        WHERE employee_id = ?
        AND status != 'không duyệt'
        AND (
            (start_date <= ? AND end_date >= ?) OR
            (start_date <= ? AND end_date >= ?) OR
            (start_date >= ? AND end_date <= ?)
        )
    `, [targetEmployeeId, start_date, start_date, end_date, end_date, start_date, end_date]);

    if (overlapCheck.length > 0) {
        return res.status(400).json({ success: false, message: 'You already have a leave application for this period' });
    }

    const [result] = await pool.query(`
        INSERT INTO leave_applications (employee_id, leave_type, start_date, end_date, days, reason, status)
        VALUES (?, ?, ?, ?, ?, ?, 'chờ xét duyệt')
    `, [targetEmployeeId, leave_type, start_date, end_date, days, reason]);

    const [newLeave] = await pool.query('SELECT * FROM leave_applications WHERE id = ?', [result.insertId]);

    await pool.query(
        'INSERT INTO activity_logs (employee_id, action, description) VALUES (?, ?, ?)',
        [req.user.id, 'CREATE_LEAVE', `Applied for ${leave_type} leave from ${start_date} to ${end_date}`]
    );

    res.status(201).json({ success: true, message: 'Leave application submitted successfully', data: newLeave[0] });
});

// @desc    Update leave status
exports.updateLeaveStatus = asyncHandler(async (req, res) => {
    const { id } = req.params;
    const { status } = req.body;

    if (!['duyệt', 'không duyệt'].includes(status)) {
        return res.status(400).json({ success: false, message: 'Status must be either duyệt or không duyệt' });
    }

    const [leaveCheck] = await pool.query('SELECT * FROM leave_applications WHERE id = ?', [id]);
    if (leaveCheck.length === 0) {
        return res.status(404).json({ success: false, message: 'Leave application not found' });
    }

    const leave = leaveCheck[0];
    if (leave.status !== 'chờ xét duyệt') {
        return res.status(400).json({ success: false, message: `Leave application is already ${leave.status}` });
    }

    await pool.query(`
        UPDATE leave_applications
        SET status = ?, approved_by = ?, approved_at = CURRENT_TIMESTAMP
        WHERE id = ?
    `, [status, req.user.id, id]);

    if (status === 'duyệt') {
        const today = new Date();
        const startDate = new Date(leave.start_date);
        const endDate = new Date(leave.end_date);
        if (today >= startDate && today <= endDate) {
            await pool.query("UPDATE employees SET status = 'on-leave' WHERE id = ?", [leave.employee_id]);
        }
    }

    await pool.query(
        'INSERT INTO activity_logs (employee_id, action, description) VALUES (?, ?, ?)',
        [req.user.id, 'UPDATE_LEAVE', `${status === 'duyệt' ? 'Approved' : 'Rejected'} leave application #${id}`]
    );

    const [updatedLeave] = await pool.query('SELECT * FROM leave_applications WHERE id = ?', [id]);
    res.status(200).json({ success: true, message: `Leave application ${status} successfully`, data: updatedLeave[0] });
});

// @desc    Delete leave application
// @route   DELETE /api/leaves/:id
// @access  Private
exports.deleteLeave = asyncHandler(async (req, res) => {
    const { id } = req.params;

    const [leaveRows] = await pool.query(
        'SELECT * FROM leave_applications WHERE id = ?',
        [id]
    );

    if (leaveRows.length === 0) {
        return res.status(404).json({
            success: false,
            message: 'Leave application not found'
        });
    }

    const leave = leaveRows[0];

    // Only allow deletion if pending or if user is admin
    if (leave.status !== 'chờ xét duyệt' && req.user.role !== 'admin') {
        return res.status(403).json({
            success: false,
            message: 'Cannot delete approved/rejected leave applications'
        });
    }

    // Employees can only delete their own pending leaves
    if (req.user.role === 'employee' && leave.employee_id !== req.user.id) {
        return res.status(403).json({
            success: false,
            message: 'Not authorized to delete this leave application'
        });
    }

    await pool.query('DELETE FROM leave_applications WHERE id = ?', [id]);

    // Log activity
    await pool.query(
        'INSERT INTO activity_logs (employee_id, action, description) VALUES (?, ?, ?)',
        [req.user.id, 'DELETE_LEAVE', `Deleted leave application #${id}`]
    );

    res.status(200).json({
        success: true,
        message: 'Leave application deleted successfully'
    });
});

// @desc    Get leave statistics
// @route   GET /api/leaves/stats/summary
// @access  Private
exports.getLeaveStats = asyncHandler(async (req, res) => {
    const { year = new Date().getFullYear() } = req.query;

    // Stats by type
    const [byTypeResult] = await pool.query(`
        SELECT leave_type, COUNT(*) as count, SUM(days) as total_days
        FROM leave_applications
        WHERE YEAR(created_at) = ? AND status = 'duyệt'
        GROUP BY leave_type
    `, [year]);

    // Stats by status
    const [byStatusResult] = await pool.query(`
        SELECT status, COUNT(*) as count
        FROM leave_applications
        WHERE YEAR(created_at) = ?
        GROUP BY status
    `, [year]);

    // Monthly trend
    const [monthlyResult] = await pool.query(`
        SELECT
            DATE_FORMAT(start_date, '%b') as month,
            COUNT(*) as count,
            SUM(days) as total_days
        FROM leave_applications
        WHERE YEAR(start_date) = ? AND status = 'duyệt'
        GROUP BY MONTH(start_date), DATE_FORMAT(start_date, '%b')
        ORDER BY MONTH(start_date)
    `, [year]);

    res.status(200).json({
        success: true,
        data: {
            byType: byTypeResult,
            byStatus: byStatusResult,
            monthlyTrend: monthlyResult
        }
    });
});
