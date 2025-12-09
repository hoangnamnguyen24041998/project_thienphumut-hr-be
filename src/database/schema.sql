SET NAMES utf8mb4;

SET CHARACTER SET utf8mb4;

-- Create DB (but DB created by Node already)
CREATE DATABASE IF NOT EXISTS `peoplehub_hr`;

USE `peoplehub_hr`;

DROP TABLE IF EXISTS refresh_tokens;

DROP TABLE IF EXISTS activity_logs;

DROP TABLE IF EXISTS contracts;

DROP TABLE IF EXISTS leave_applications;

DROP TABLE IF EXISTS employees;

DROP TABLE IF EXISTS departments;
CREATE TABLE departments (
id INT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    description TEXT,
manager_id INT, employee_count INT DEFAULT 0, budget DECIMAL(12, 2),
    color VARCHAR(20),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE employees (
id INT AUTO_INCREMENT PRIMARY KEY, employee_id VARCHAR(100),
    first_name VARCHAR(100) NOT NULL,
    last_name VARCHAR(100) NOT NULL,
email VARCHAR(191) UNIQUE NOT NULL,
    password VARCHAR(255) NOT NULL,
    phone VARCHAR(20),
    date_of_birth DATE,
gender ENUM(
    'male',
    'female',
    'other',
    'prefer-not'
) DEFAULT 'prefer-not',
    job_title VARCHAR(100),
department_id INT,
reports_to INT,
employment_type ENUM(
    'full-time',
    'part-time',
    'contract',
    'intern'
) DEFAULT 'full-time',
    start_date DATE,
salary DECIMAL(12, 2),
pay_frequency ENUM(
    'monthly',
    'bi-weekly',
    'weekly',
    'annually'
) DEFAULT 'monthly',
    address VARCHAR(255),
    city VARCHAR(100),
    state VARCHAR(100),
    zip_code VARCHAR(20),
    country VARCHAR(100) DEFAULT 'United States',
    photo TEXT,
status ENUM(
    'active',
    'on-leave',
    'inactive'
) DEFAULT 'active',
performance_score DECIMAL(5, 2) DEFAULT 0,
role ENUM(
    'admin',
    'manager',
    'employee'
) DEFAULT 'employee',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    FOREIGN KEY (department_id) REFERENCES departments(id) ON DELETE SET NULL,
    FOREIGN KEY (reports_to) REFERENCES employees(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE leave_applications (
id INT AUTO_INCREMENT PRIMARY KEY,
employee_id INT NOT NULL,
leave_type VARCHAR(100) NOT NULL,
    start_date DATE NOT NULL,
    end_date DATE NOT NULL,
days INT NOT NULL,
    reason TEXT,
status VARCHAR(100) DEFAULT 'chờ xét duyệt',
approved_by INT,
approved_at TIMESTAMP NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE,
    FOREIGN KEY (approved_by) REFERENCES employees(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE contracts (
id INT AUTO_INCREMENT PRIMARY KEY,
employee_id INT NOT NULL,
contract_type VARCHAR(50) NOT NULL,
contract_number VARCHAR(191),
    start_date DATE NOT NULL,
    end_date DATE,
salary DECIMAL(12, 2),
    terms TEXT,
status VARCHAR(100) DEFAULT 'dự thảo hợp đồng',
    file_path VARCHAR(255),
signed_at TIMESTAMP NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE activity_logs (
id INT AUTO_INCREMENT PRIMARY KEY, employee_id INT,
    action VARCHAR(100) NOT NULL,
    description TEXT,
    ip_address VARCHAR(45),
created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE refresh_tokens (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    employee_id INT NOT NULL,
    token VARCHAR(512) NOT NULL,
    expires_at DATETIME,
    revoked TINYINT(1) DEFAULT 0,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (employee_id) REFERENCES employees (id) ON DELETE CASCADE
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4;

CREATE INDEX idx_employee_email ON employees(email);
CREATE INDEX idx_refresh_token ON refresh_tokens (token (191));

CREATE INDEX idx_contract_number ON contracts (contract_number (191));

SELECT 'Database schema created successfully!' AS message;
