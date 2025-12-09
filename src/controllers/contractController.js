const { pool } = require('../config/database');
const asyncHandler = require('../utils/asyncHandler');

// @desc    Get all contracts
// @route   GET /api/contracts
// @access  Private
exports.getContracts = asyncHandler(async (req, res) => {
    const {
        status,
        employee_id,
        contract_type,
        page = 1,
        limit = 20
    } = req.query;

    let query = `
        SELECT
            c.*,
            e.first_name,
            e.last_name,
            e.employee_id as employee_code,
            e.email,
            e.job_title,
            e.photo as employee_photo,
            d.name as department
        FROM contracts c
        JOIN employees e ON c.employee_id = e.id
        LEFT JOIN departments d ON e.department_id = d.id
        WHERE 1=1
    `;

    const queryParams = [];

    // Employees can only see their own contracts
    if (req.user.role === 'employee') {
        query += ` AND c.employee_id = ?`;
        queryParams.push(req.user.id);
    }

    if (status) {
        query += ` AND c.status = ?`;
        queryParams.push(status);
    }

    if (employee_id) {
        query += ` AND c.employee_id = ?`;
        queryParams.push(employee_id);
    }

    if (contract_type) {
        query += ` AND c.contract_type = ?`;
        queryParams.push(contract_type);
    }

    // Count total
    const [countResult] = await pool.query(
        `SELECT COUNT(*) as count FROM (${query}) as count_query`,
        queryParams
    );
    const total = countResult[0].count;

    // Add pagination
    query += ` ORDER BY c.created_at DESC LIMIT ? OFFSET ?`;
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

// @desc    Get single contract
// @route   GET /api/contracts/:id
// @access  Private
exports.getContract = asyncHandler(async (req, res) => {
    const { id } = req.params;

    const [rows] = await pool.query(`
        SELECT
            c.*,
            e.first_name,
            e.last_name,
            e.employee_id as employee_code,
            e.email,
            e.job_title,
            e.phone,
            e.photo as employee_photo,
            d.name as department
        FROM contracts c
        JOIN employees e ON c.employee_id = e.id
        LEFT JOIN departments d ON e.department_id = d.id
        WHERE c.id = ?
    `, [id]);

    if (rows.length === 0) {
        return res.status(404).json({ success: false, message: 'Contract not found' });
    }

    const contract = rows[0];

    if (req.user.role === 'employee' && contract.employee_id !== req.user.id) {
        return res.status(403).json({ success: false, message: 'Not authorized to view this contract' });
    }

    res.status(200).json({ success: true, data: contract });
});

// @desc    Create contract
// @route   POST /api/contracts
// @access  Private (Admin/Manager)
exports.createContract = asyncHandler(async (req, res) => {
    const {
        employee_id,
        contract_type,
        start_date,
        end_date,
        salary,
        terms,
        status = 'dự thảo hợp đồng'
    } = req.body;

    // Generate contract number
    const [lastContract] = await pool.query(
        "SELECT contract_number FROM contracts WHERE contract_number LIKE 'CNT-%' ORDER BY id DESC LIMIT 1"
    );

    let newContractNumber = 'CNT-2024-001';
    if (lastContract.length > 0) {
        const lastNumber = parseInt(lastContract[0].contract_number.split('-')[2]);
        const year = new Date().getFullYear();
        newContractNumber = `CNT-${year}-${String(lastNumber + 1).padStart(3, '0')}`;
    }

    // Check if employee exists
    const [employeeCheck] = await pool.query(
        'SELECT id FROM employees WHERE id = ?',
        [employee_id]
    );

    if (employeeCheck.length === 0) {
        return res.status(404).json({ success: false, message: 'Employee not found' });
    }

    const [result] = await pool.query(`
        INSERT INTO contracts (
            employee_id, contract_type, contract_number, start_date,
            end_date, salary, terms, status
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `, [employee_id, contract_type, newContractNumber, start_date, end_date, salary, terms, status]);

    const [newContract] = await pool.query('SELECT * FROM contracts WHERE id = ?', [result.insertId]);

    // Log activity
    await pool.query(
        'INSERT INTO activity_logs (employee_id, action, description) VALUES (?, ?, ?)',
        [req.user.id, 'CREATE_CONTRACT', `Created contract ${newContractNumber} for employee ID ${employee_id}`]
    );

    res.status(201).json({
        success: true,
        message: 'Contract created successfully',
        data: newContract[0]
    });
});

// @desc    Update contract
// @route   PUT /api/contracts/:id
// @access  Private (Admin/Manager)
exports.updateContract = asyncHandler(async (req, res) => {
    const { id } = req.params;

    const [exists] = await pool.query('SELECT id FROM contracts WHERE id = ?', [id]);
    if (exists.length === 0) {
        return res.status(404).json({ success: false, message: 'Contract not found' });
    }

    const allowedFields = [
        'contract_type', 'start_date', 'end_date', 'salary',
        'terms', 'status', 'file_path', 'signed_at'
    ];

    const updates = [];
    const values = [];

    Object.keys(req.body).forEach(key => {
        if (allowedFields.includes(key) && req.body[key] !== undefined) {
            updates.push(`${key} = ?`);
            values.push(req.body[key]);
        }
    });

    if (updates.length === 0) {
        return res.status(400).json({ success: false, message: 'No valid fields to update' });
    }

    values.push(id);
    const [result] = await pool.query(
        `UPDATE contracts SET ${updates.join(', ')} WHERE id = ?`,
        values
    );

    // Log activity
    await pool.query(
        'INSERT INTO activity_logs (employee_id, action, description) VALUES (?, ?, ?)',
        [req.user.id, 'UPDATE_CONTRACT', `Updated contract #${id}`]
    );

    res.status(200).json({ success: true, message: 'Contract updated successfully' });
});

// @desc    Delete contract
// @route   DELETE /api/contracts/:id
// @access  Private (Admin)
exports.deleteContract = asyncHandler(async (req, res) => {
    const { id } = req.params;

    const [contractResult] = await pool.query(
        'SELECT contract_number FROM contracts WHERE id = ?',
        [id]
    );

    if (contractResult.length === 0) {
        return res.status(404).json({ success: false, message: 'Contract not found' });
    }

    await pool.query('DELETE FROM contracts WHERE id = ?', [id]);

    // Log activity
    await pool.query(
        'INSERT INTO activity_logs (employee_id, action, description) VALUES (?, ?, ?)',
        [req.user.id, 'DELETE_CONTRACT', `Deleted contract #${id}`]
    );

    res.status(200).json({ success: true, message: 'Contract deleted successfully' });
});

// @desc    Sign contract
// @route   POST /api/contracts/:id/sign
// @access  Private (Admin/Manager)
exports.signContract = asyncHandler(async (req, res) => {
    const { id } = req.params;

    const [contractResult] = await pool.query('SELECT * FROM contracts WHERE id = ?', [id]);

    if (contractResult.length === 0) {
        return res.status(404).json({ success: false, message: 'Contract not found' });
    }

    const contract = contractResult[0];

    if (contract.status === 'còn thời hạn' && contract.signed_at) {
        return res.status(400).json({ success: false, message: 'Contract is already signed' });
    }

    await pool.query(`
        UPDATE contracts
        SET status = 'còn thời hạn', signed_at = CURRENT_TIMESTAMP
        WHERE id = ?
    `, [id]);

    // Log activity
    await pool.query(
        'INSERT INTO activity_logs (employee_id, action, description) VALUES (?, ?, ?)',
        [req.user.id, 'SIGN_CONTRACT', `Signed contract ${contract.contract_number}`]
    );

    // Fetch updated contract
    const [updatedContract] = await pool.query('SELECT * FROM contracts WHERE id = ?', [id]);

    res.status(200).json({
        success: true,
        message: 'Contract signed successfully',
        data: updatedContract[0]
    });
});

// @desc    Get contract statistics
// @route   GET /api/contracts/stats/summary
// @access  Private (Admin/Manager)
exports.getContractStats = asyncHandler(async (req, res) => {
    // Contracts by type
    const [byTypeResult] = await pool.query(`
        SELECT contract_type, COUNT(*) as count
        FROM contracts
        GROUP BY contract_type
    `);

    // Contracts by status
    const [byStatusResult] = await pool.query(`
        SELECT status, COUNT(*) as count
        FROM contracts
        GROUP BY status
    `);

    // Expiring soon (within 30 days)
    const [expiringSoonResult] = await pool.query(`
        SELECT
            c.*,
            e.first_name,
            e.last_name,
            e.employee_id as employee_code,
            e.photo as employee_photo
        FROM contracts c
        JOIN employees e ON c.employee_id = e.id
        WHERE c.end_date IS NOT NULL
        AND c.end_date BETWEEN CURDATE() AND DATE_ADD(CURDATE(), INTERVAL 30 DAY)
        AND c.status = 'còn thời hạn'
        ORDER BY c.end_date
    `);

    res.status(200).json({
        success: true,
        data: {
            byType: byTypeResult,
            byStatus: byStatusResult,
            expiringSoon: expiringSoonResult
        }
    });
});

