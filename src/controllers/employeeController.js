const bcrypt = require('bcryptjs');
const { pool } = require('../config/database');
const asyncHandler = require('../utils/asyncHandler');

// @desc    Get all employees
// @route   GET /api/employees
// @access  Private
exports.getEmployees = asyncHandler(async (req, res) => {
    const {
        status,
        department,
        search,
        page = 1,
        limit = 50,
        sortBy = 'created_at',
        order = 'DESC'
    } = req.query;

    let query = `
        SELECT
            e.*,
            d.name as department_name,
            d.color as department_color,
            m.first_name as manager_first_name,
            m.last_name as manager_last_name
        FROM employees e
        LEFT JOIN departments d ON e.department_id = d.id
        LEFT JOIN employees m ON e.reports_to = m.id
        WHERE 1=1
    `;

    const queryParams = [];

    if (status) {
        query += ` AND e.status = ?`;
        queryParams.push(status);
    }

    if (department) {
        query += ` AND e.department_id = ?`;
        queryParams.push(department);
    }

    if (search) {
        query += ` AND (
            e.first_name LIKE ? OR
            e.last_name LIKE ? OR
            e.email LIKE ? OR
            e.employee_id LIKE ?
        )`;
        const searchTerm = `%${search}%`;
        queryParams.push(searchTerm, searchTerm, searchTerm, searchTerm);
    }

    const [countResult] = await pool.query(`SELECT COUNT(*) as count FROM (${query}) as count_query`, queryParams);
    const total = countResult[0].count;

    query += ` ORDER BY e.${sortBy} ${order} LIMIT ? OFFSET ?`;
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

// @desc    Get single employee
// @route   GET /api/employees/:id
// @access  Private
exports.getEmployee = asyncHandler(async (req, res) => {
    const { id } = req.params;

    const [rows] = await pool.query(`
        SELECT
            e.*,
            d.name as department_name,
            d.color as department_color,
            m.first_name as manager_first_name,
            m.last_name as manager_last_name,
            m.email as manager_email
        FROM employees e
        LEFT JOIN departments d ON e.department_id = d.id
        LEFT JOIN employees m ON e.reports_to = m.id
        WHERE e.id = ?
    `, [id]);

    if (rows.length === 0) {
        return res.status(404).json({ success: false, message: 'Employee not found' });
    }

    const [subordinates] = await pool.query(
        `SELECT id, employee_id, first_name, last_name, job_title, email
         FROM employees WHERE reports_to = ?`, [id]
    );

    const [leaves] = await pool.query(
        `SELECT * FROM leave_applications
         WHERE employee_id = ?
         ORDER BY created_at DESC
         LIMIT 5`, [id]
    );

    const [contracts] = await pool.query(
        `SELECT * FROM contracts
         WHERE employee_id = ?
         ORDER BY created_at DESC`, [id]
    );

    const employee = rows[0];
    delete employee.password;

    res.status(200).json({
        success: true,
        data: {
            ...employee,
            subordinates,
            recentLeaves: leaves,
            contracts
        }
    });
});

// @desc    Create new employee
// @route   POST /api/employees
// @access  Private (Admin/Manager)
exports.createEmployee = asyncHandler(async (req, res) => {
    const {
        first_name, last_name, email, password = 'password123',
        phone, date_of_birth, gender, job_title, department_id,
        reports_to, employment_type, start_date, salary, pay_frequency,
        address, city, state, zip_code, country, photo, role = 'employee'
    } = req.body;

    const [emailExists] = await pool.query('SELECT id FROM employees WHERE email = ?', [email]);
    if (emailExists.length > 0) {
        return res.status(400).json({ success: false, message: 'Employee with this email already exists' });
    }

    const [lastEmployee] = await pool.query('SELECT employee_id FROM employees ORDER BY id DESC LIMIT 1');
    let newEmployeeId = 'EMP-001';
    if (lastEmployee.length > 0) {
        const lastId = parseInt(lastEmployee[0].employee_id.split('-')[1]);
        newEmployeeId = `EMP-${String(lastId + 1).padStart(3, '0')}`;
    }

    const hashedPassword = await bcrypt.hash(password, 10);

    const [result] = await pool.query(`
        INSERT INTO employees (
            employee_id, first_name, last_name, email, password, phone,
            date_of_birth, gender, job_title, department_id, reports_to,
            employment_type, start_date, salary, pay_frequency,
            address, city, state, zip_code, country, photo, role, status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active')
    `, [
        newEmployeeId, first_name, last_name, email, hashedPassword, phone,
        date_of_birth, gender, job_title, department_id, reports_to,
        employment_type, start_date, salary, pay_frequency,
        address, city, state, zip_code, country, photo, role
    ]);

    const [newEmployee] = await pool.query('SELECT * FROM employees WHERE id = ?', [result.insertId]);
    delete newEmployee[0].password;

    if (department_id) {
        await pool.query('UPDATE departments SET employee_count = employee_count + 1 WHERE id = ?', [department_id]);
    }

    await pool.query(
        'INSERT INTO activity_logs (employee_id, action, description) VALUES (?, ?, ?)',
        [req.user.id, 'CREATE_EMPLOYEE', `Created new employee: ${first_name} ${last_name}`]
    );

    res.status(201).json({
        success: true,
        message: 'Employee created successfully',
        data: newEmployee[0]
    });
});

// @desc    Update employee
// @route   PUT /api/employees/:id
// @access  Private (Admin/Manager)
exports.updateEmployee = asyncHandler(async (req, res) => {
    const { id } = req.params;

    // Check if employee exists
    const [employeeExists] = await pool.query(
        'SELECT id, department_id FROM employees WHERE id = ?',
        [id]
    );

    if (employeeExists.length === 0) {
        return res.status(404).json({ success: false, message: 'Employee not found' });
    }

    const oldDepartmentId = employeeExists[0].department_id;

    const allowedFields = [
        'first_name', 'last_name', 'email', 'phone', 'date_of_birth', 'gender',
        'job_title', 'department_id', 'reports_to', 'employment_type',
        'start_date', 'salary', 'pay_frequency', 'address', 'city', 'state',
        'zip_code', 'country', 'status', 'performance_score', 'role', 'photo'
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
    await pool.query(`UPDATE employees SET ${updates.join(', ')} WHERE id = ?`, values);

    const [updatedEmployee] = await pool.query('SELECT * FROM employees WHERE id = ?', [id]);
    const employee = updatedEmployee[0];
    delete employee.password;

    // Update department counts if department changed
    if (req.body.department_id && req.body.department_id !== oldDepartmentId) {
        if (oldDepartmentId) {
            await pool.query('UPDATE departments SET employee_count = employee_count - 1 WHERE id = ?', [oldDepartmentId]);
        }
        await pool.query('UPDATE departments SET employee_count = employee_count + 1 WHERE id = ?', [req.body.department_id]);
    }

    // Log activity
    await pool.query(
        'INSERT INTO activity_logs (employee_id, action, description) VALUES (?, ?, ?)',
        [req.user.id, 'UPDATE_EMPLOYEE', `Updated employee: ${employee.first_name} ${employee.last_name}`]
    );

    res.status(200).json({
        success: true,
        message: 'Employee updated successfully',
        data: employee
    });
});

// @desc    Delete employee
// @route   DELETE /api/employees/:id
// @access  Private (Admin only)
exports.deleteEmployee = asyncHandler(async (req, res) => {
    const { id } = req.params;

    const [employeeResult] = await pool.query(
        'SELECT id, first_name, last_name, department_id FROM employees WHERE id = ?',
        [id]
    );

    if (employeeResult.length === 0) {
        return res.status(404).json({ success: false, message: 'Employee not found' });
    }

    const employee = employeeResult[0];

    if (parseInt(id) === req.user.id) {
        return res.status(400).json({ success: false, message: 'You cannot delete your own account' });
    }

    await pool.query('DELETE FROM employees WHERE id = ?', [id]);

    if (employee.department_id) {
        await pool.query('UPDATE departments SET employee_count = employee_count - 1 WHERE id = ?', [employee.department_id]);
    }

    await pool.query(
        'INSERT INTO activity_logs (employee_id, action, description) VALUES (?, ?, ?)',
        [req.user.id, 'DELETE_EMPLOYEE', `Deleted employee: ${employee.first_name} ${employee.last_name}`]
    );

    res.status(200).json({ success: true, message: 'Employee deleted successfully' });
});

// @desc    Get top performing employees
// @route   GET /api/employees/top/performers
// @access  Private
exports.getTopPerformers = asyncHandler(async (req, res) => {
    const { limit = 5 } = req.query;

    const [rows] = await pool.query(
        `SELECT
            e.id,
            e.employee_id,
            e.first_name,
            e.last_name,
            e.job_title,
            e.performance_score,
            d.name as department,
            d.color as department_color
        FROM employees e
        LEFT JOIN departments d ON e.department_id = d.id
        WHERE e.status = 'active' AND e.performance_score > 0
        ORDER BY e.performance_score DESC
        LIMIT ?`,
        [parseInt(limit)]
    );

    res.status(200).json({
        success: true,
        count: rows.length,
        data: rows
    });
});

// @desc    Get employee statistics
// @route   GET /api/employees/statistics
// @access  Private
exports.getEmployeeStatistics = asyncHandler(async (req, res) => {
    const [statusStats] = await pool.query(`
        SELECT status, COUNT(*) as count
        FROM employees
        GROUP BY status
    `);

    const [departmentStats] = await pool.query(`
        SELECT d.name as department, COUNT(e.id) as count
        FROM departments d
        LEFT JOIN employees e ON d.id = e.department_id
        GROUP BY d.name
        ORDER BY count DESC
    `);

    const [employmentTypeStats] = await pool.query(`
        SELECT employment_type, COUNT(*) as count
        FROM employees
        GROUP BY employment_type
    `);

    const [genderStats] = await pool.query(`
        SELECT gender, COUNT(*) as count
        FROM employees
        WHERE gender IS NOT NULL
        GROUP BY gender
    `);

    const [avgSalaryByDept] = await pool.query(`
        SELECT d.name as department, ROUND(AVG(e.salary), 2) as avg_salary
        FROM departments d
        LEFT JOIN employees e ON d.id = e.department_id
        WHERE e.salary IS NOT NULL
        GROUP BY d.name
        ORDER BY avg_salary DESC
    `);

    res.status(200).json({
        success: true,
        data: {
            byStatus: statusStats,
            byDepartment: departmentStats,
            byEmploymentType: employmentTypeStats,
            byGender: genderStats,
            avgSalaryByDepartment: avgSalaryByDept
        }
    });
});
