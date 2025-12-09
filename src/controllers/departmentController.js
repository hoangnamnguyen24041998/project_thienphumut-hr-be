const { pool } = require('../config/database');
const asyncHandler = require('../utils/asyncHandler');

// @desc    Get all departments
// @route   GET /api/departments
// @access  Private
exports.getDepartments = asyncHandler(async (req, res) => {
    const [rows] = await pool.query(`
        SELECT
            d.*,
            e.first_name as manager_first_name,
            e.last_name as manager_last_name,
            e.email as manager_email,
            e.photo as manager_photo,
            COUNT(emp.id) as actual_employee_count
        FROM departments d
        LEFT JOIN employees e ON d.manager_id = e.id
        LEFT JOIN employees emp ON d.id = emp.department_id AND emp.status = 'active'
        GROUP BY d.id, e.first_name, e.last_name, e.email, e.photo
        ORDER BY d.name
    `);

    res.status(200).json({
        success: true,
        count: rows.length,
        data: rows
    });
});

// @desc    Get single department
// @route   GET /api/departments/:id
// @access  Private
exports.getDepartment = asyncHandler(async (req, res) => {
    const { id } = req.params;

    const [deptRows] = await pool.query(`
        SELECT
            d.*,
            e.first_name as manager_first_name,
            e.last_name as manager_last_name,
            e.email as manager_email,
            e.photo as manager_photo
        FROM departments d
        LEFT JOIN employees e ON d.manager_id = e.id
        WHERE d.id = ?
    `, [id]);

    if (deptRows.length === 0) {
        return res.status(404).json({ success: false, message: 'Department not found' });
    }

    const [employeesRows] = await pool.query(`
        SELECT
            id, employee_id, first_name, last_name, email, job_title,
            employment_type, status, performance_score, photo
        FROM employees
        WHERE department_id = ?
        ORDER BY created_at DESC
    `, [id]);

    const [statsRows] = await pool.query(`
        SELECT
            SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END) as active_count,
            SUM(CASE WHEN status = 'on-leave' THEN 1 ELSE 0 END) as on_leave_count,
            SUM(CASE WHEN status = 'inactive' THEN 1 ELSE 0 END) as inactive_count,
            ROUND(AVG(salary), 2) as avg_salary,
            ROUND(AVG(performance_score), 2) as avg_performance
        FROM employees
        WHERE department_id = ?
    `, [id]);

    res.status(200).json({
        success: true,
        data: {
            ...deptRows[0],
            employees: employeesRows,
            statistics: statsRows[0]
        }
    });
});

// @desc    Create department
// @route   POST /api/departments
// @access  Private (Admin)
exports.createDepartment = asyncHandler(async (req, res) => {
    const { name, description, manager_id, budget, color } = req.body;

    const [exists] = await pool.query('SELECT id FROM departments WHERE name = ?', [name]);
    if (exists.length > 0) {
        return res.status(400).json({ success: false, message: 'Department with this name already exists' });
    }

    const [result] = await pool.query(
        `INSERT INTO departments (name, description, manager_id, budget, color)
         VALUES (?, ?, ?, ?, ?)`,
        [name, description, manager_id, budget, color]
    );

    const [newDept] = await pool.query('SELECT * FROM departments WHERE id = ?', [result.insertId]);

    await pool.query(
        'INSERT INTO activity_logs (employee_id, action, description) VALUES (?, ?, ?)',
        [req.user.id, 'CREATE_DEPARTMENT', `Created department: ${name}`]
    );

    res.status(201).json({
        success: true,
        message: 'Department created successfully',
        data: newDept[0]
    });
});

// @desc    Update department
// @route   PUT /api/departments/:id
// @access  Private (Admin)
exports.updateDepartment = asyncHandler(async (req, res) => {
    const { id } = req.params;

    const [exists] = await pool.query('SELECT id FROM departments WHERE id = ?', [id]);
    if (exists.length === 0) {
        return res.status(404).json({ success: false, message: 'Department not found' });
    }

    const allowedFields = ['name', 'description', 'manager_id', 'budget', 'color', 'employee_count'];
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
    await pool.query(`UPDATE departments SET ${updates.join(', ')} WHERE id = ?`, values);

    const [updatedDept] = await pool.query('SELECT * FROM departments WHERE id = ?', [id]);

    await pool.query(
        'INSERT INTO activity_logs (employee_id, action, description) VALUES (?, ?, ?)',
        [req.user.id, 'UPDATE_DEPARTMENT', `Updated department: ${updatedDept[0].name}`]
    );

    res.status(200).json({
        success: true,
        message: 'Department updated successfully',
        data: updatedDept[0]
    });
});

// @desc    Delete department
// @route   DELETE /api/departments/:id
// @access  Private (Admin)
exports.deleteDepartment = asyncHandler(async (req, res) => {
    const { id } = req.params;

    const [deptRows] = await pool.query('SELECT name FROM departments WHERE id = ?', [id]);
    if (deptRows.length === 0) {
        return res.status(404).json({ success: false, message: 'Department not found' });
    }

    const [empCount] = await pool.query('SELECT COUNT(*) as count FROM employees WHERE department_id = ?', [id]);
    if (empCount[0].count > 0) {
        return res.status(400).json({ success: false, message: 'Cannot delete department with employees. Please reassign employees first.' });
    }

    await pool.query('DELETE FROM departments WHERE id = ?', [id]);

    await pool.query(
        'INSERT INTO activity_logs (employee_id, action, description) VALUES (?, ?, ?)',
        [req.user.id, 'DELETE_DEPARTMENT', `Deleted department: ${deptRows[0].name}`]
    );

    res.status(200).json({ success: true, message: 'Department deleted successfully' });
});

// @desc    Add employee to department
// @route   POST /api/departments/:id/employees
// @access  Private (Admin)
exports.addEmployeeToDepartment = asyncHandler(async (req, res) => {
    const { id } = req.params;
    const { employee_id } = req.body;

    const [deptRows] = await pool.query('SELECT name FROM departments WHERE id = ?', [id]);
    if (deptRows.length === 0) {
        return res.status(404).json({ success: false, message: 'Department not found' });
    }

    const [empRows] = await pool.query('SELECT id, first_name, last_name, department_id FROM employees WHERE id = ?', [employee_id]);
    if (empRows.length === 0) {
        return res.status(404).json({ success: false, message: 'Employee not found' });
    }

    const employee = empRows[0];
    if (employee.department_id === parseInt(id)) {
        return res.status(400).json({ success: false, message: 'Employee is already in this department' });
    }

    await pool.query('UPDATE employees SET department_id = ? WHERE id = ?', [id, employee_id]);

    await pool.query(
        'INSERT INTO activity_logs (employee_id, action, description) VALUES (?, ?, ?)',
        [req.user.id, 'ADD_EMPLOYEE_TO_DEPARTMENT', `Added ${employee.first_name} ${employee.last_name} to department: ${deptRows[0].name}`]
    );

    res.status(200).json({ success: true, message: 'Employee added to department successfully' });
});

// @desc    Remove employee from department
// @route   DELETE /api/departments/:id/employees/:employeeId
// @access  Private (Admin)
exports.removeEmployeeFromDepartment = asyncHandler(async (req, res) => {
    const { id, employeeId } = req.params;

    // Check if department exists
    const [deptRows] = await pool.query(
        'SELECT name FROM departments WHERE id = ?',
        [id]
    );

    if (deptRows.length === 0) {
        return res.status(404).json({
            success: false,
            message: 'Department not found'
        });
    }

    // Check if employee exists and is in this department
    const [empRows] = await pool.query(
        'SELECT id, first_name, last_name, department_id FROM employees WHERE id = ?',
        [employeeId]
    );

    if (empRows.length === 0) {
        return res.status(404).json({
            success: false,
            message: 'Employee not found'
        });
    }

    const employee = empRows[0];

    if (employee.department_id !== parseInt(id)) {
        return res.status(400).json({
            success: false,
            message: 'Employee is not in this department'
        });
    }

    // Remove employee from department (set department_id to NULL)
    await pool.query(
        'UPDATE employees SET department_id = NULL WHERE id = ?',
        [employeeId]
    );

    // Log activity
    await pool.query(
        'INSERT INTO activity_logs (employee_id, action, description) VALUES (?, ?, ?)',
        [req.user.id, 'REMOVE_EMPLOYEE_FROM_DEPARTMENT', `Removed ${employee.first_name} ${employee.last_name} from department: ${deptRows[0].name}`]
    );

    res.status(200).json({
        success: true,
        message: 'Employee removed from department successfully'
    });
});
