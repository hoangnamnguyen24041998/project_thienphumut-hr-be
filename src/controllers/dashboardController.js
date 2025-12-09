const { pool } = require('../config/database');
const asyncHandler = require('../utils/asyncHandler');

// @desc    Get dashboard statistics
// @route   GET /api/dashboard/stats
// @access  Private
exports.getDashboardStats = asyncHandler(async (req, res) => {
    // Get basic stats from view
    const [statsResult] = await pool.query('SELECT * FROM dashboard_stats');
    const stats = statsResult[0];

    // Get new employees by month (last 3 months)
    const [newEmployeesResult] = await pool.query(`
        SELECT
            DATE_FORMAT(created_at, '%M') as month,
            COUNT(*) as count
        FROM employees
        WHERE created_at >= DATE_SUB(CURDATE(), INTERVAL 3 MONTH)
        GROUP BY MONTH(created_at)
        ORDER BY MONTH(created_at)
    `);

    // Get department distribution
    const [departmentDistResult] = await pool.query(`
        SELECT
            d.name,
            d.color,
            COUNT(e.id) as employee_count
        FROM departments d
        LEFT JOIN employees e ON d.id = e.department_id AND e.status = 'active'
        GROUP BY d.id, d.name, d.color
        ORDER BY employee_count DESC
    `);

    // Get top 5 employees by performance
    const [topEmployeesResult] = await pool.query(`
        SELECT
            e.id,
            e.first_name,
            e.last_name,
            e.job_title,
            e.performance_score,
            e.photo,
            d.name as department
        FROM employees e
        LEFT JOIN departments d ON e.department_id = d.id
        WHERE e.status = 'active' AND e.performance_score > 0
        ORDER BY e.performance_score DESC
        LIMIT 5
    `);

    // Get recent activities
    const [recentActivitiesResult] = await pool.query(`
        SELECT
            al.action,
            al.description,
            al.created_at,
            e.first_name,
            e.last_name
        FROM activity_logs al
        LEFT JOIN employees e ON al.employee_id = e.id
        ORDER BY al.created_at DESC
        LIMIT 10
    `);

    // Get leave statistics (current year)
    const [leaveStatsResult] = await pool.query(`
        SELECT
            status,
            COUNT(*) as count
        FROM leave_applications
        WHERE YEAR(created_at) = YEAR(CURDATE())
        GROUP BY status
    `);

    res.status(200).json({
        success: true,
        data: {
            stats,
            newEmployeesByMonth: newEmployeesResult,
            departmentDistribution: departmentDistResult,
            topEmployees: topEmployeesResult,
            recentActivities: recentActivitiesResult,
            leaveStats: leaveStatsResult
        }
    });
});

// @desc    Get monthly trends
// @route   GET /api/dashboard/trends
// @access  Private
exports.getMonthlyTrends = asyncHandler(async (req, res) => {
    const { months = 6 } = req.query;

    // MySQL doesn’t have generate_series or date_trunc, so we use a helper table of months
    const [trendsResult] = await pool.query(`
        SELECT
            DATE_FORMAT(m.month, '%b %Y') as month_name,
            IFNULL(e.new_employees, 0) as new_employees,
            IFNULL(l.leaves_taken, 0) as leaves_taken,
            IFNULL(c.contracts_signed, 0) as contracts_signed
        FROM (
            SELECT LAST_DAY(DATE_SUB(CURDATE(), INTERVAL seq MONTH)) as month
            FROM (
                SELECT 0 as seq UNION ALL SELECT 1 UNION ALL SELECT 2 UNION ALL 
                SELECT 3 UNION ALL SELECT 4 UNION ALL SELECT 5 UNION ALL SELECT 6
                UNION ALL SELECT 7 UNION ALL SELECT 8 UNION ALL SELECT 9 UNION ALL SELECT 10
            ) as seqs
            WHERE seq < ?
        ) m
        LEFT JOIN (
            SELECT DATE_FORMAT(created_at, '%Y-%m-01') as month, COUNT(*) as new_employees
            FROM employees
            GROUP BY DATE_FORMAT(created_at, '%Y-%m-01')
        ) e ON m.month = e.month
        LEFT JOIN (
            SELECT DATE_FORMAT(created_at, '%Y-%m-01') as month, COUNT(*) as leaves_taken
            FROM leave_applications
            WHERE status = 'approved'
            GROUP BY DATE_FORMAT(created_at, '%Y-%m-01')
        ) l ON m.month = l.month
        LEFT JOIN (
            SELECT DATE_FORMAT(signed_at, '%Y-%m-01') as month, COUNT(*) as contracts_signed
            FROM contracts
            WHERE signed_at IS NOT NULL
            GROUP BY DATE_FORMAT(signed_at, '%Y-%m-01')
        ) c ON m.month = c.month
        ORDER BY m.month
    `, [months]);

    res.status(200).json({
        success: true,
        data: trendsResult
    });
});
