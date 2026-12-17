-- ==========================================
-- AI PHARMACY INVENTORY SYSTEM
-- Database Schema
-- Version: 1.1 (Security & Audit Ready)
-- ==========================================

-- Non-destructive base schema initialization.
-- Do not recreate or wipe an existing production database; use versioned migrations in database/migrations/.

CREATE DATABASE IF NOT EXISTS pharmacy_inventory
CHARACTER SET utf8mb4
COLLATE utf8mb4_unicode_ci;

USE pharmacy_inventory;

-- ==========================================
-- 1. BRANCHES
-- ==========================================

CREATE TABLE branches (
    branch_id INT AUTO_INCREMENT PRIMARY KEY,
    branch_name VARCHAR(150) NOT NULL,
    branch_code VARCHAR(30) NOT NULL UNIQUE,
    address VARCHAR(255),
    phone VARCHAR(30),
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

-- ==========================================
-- 2. ROLES
-- ==========================================

CREATE TABLE roles (
    role_id INT AUTO_INCREMENT PRIMARY KEY,
    role_name VARCHAR(50) NOT NULL UNIQUE,
    description VARCHAR(255)
) ENGINE=InnoDB;

-- ==========================================
-- 3. USERS
-- ==========================================

CREATE TABLE users (
    user_id INT AUTO_INCREMENT PRIMARY KEY,
    branch_id INT NULL,
    role_id INT NOT NULL,
    full_name VARCHAR(150) NOT NULL,
    email VARCHAR(150) NOT NULL UNIQUE,
    password_hash VARCHAR(255) NOT NULL,
    account_status ENUM('pending', 'active', 'inactive') NOT NULL DEFAULT 'pending',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT fk_users_branch
        FOREIGN KEY (branch_id)
        REFERENCES branches(branch_id),

    CONSTRAINT fk_users_role
        FOREIGN KEY (role_id)
        REFERENCES roles(role_id),

    INDEX idx_users_status (account_status)
) ENGINE=InnoDB;

-- ==========================================
-- 4. CATEGORIES
-- ==========================================

CREATE TABLE categories (
    category_id INT AUTO_INCREMENT PRIMARY KEY,
    category_name VARCHAR(100) NOT NULL UNIQUE,
    description VARCHAR(255)
) ENGINE=InnoDB;

-- ==========================================
-- 5. MEDICINES
-- ==========================================

CREATE TABLE medicines (
    medicine_id INT AUTO_INCREMENT PRIMARY KEY,
    category_id INT,
    medicine_name VARCHAR(200) NOT NULL,
    generic_name VARCHAR(200),
    barcode VARCHAR(100) UNIQUE,
    manufacturer VARCHAR(150),
    unit VARCHAR(50) NOT NULL DEFAULT 'piece',
    minimum_stock INT NOT NULL DEFAULT 0,
    is_controlled BOOLEAN NOT NULL DEFAULT FALSE,
    criticality TINYINT NOT NULL DEFAULT 1,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT fk_medicines_category
        FOREIGN KEY (category_id)
        REFERENCES categories(category_id),

    CONSTRAINT chk_minimum_stock
        CHECK (minimum_stock >= 0),

    CONSTRAINT chk_medicine_criticality
        CHECK (criticality IN (1, 2, 3))
) ENGINE=InnoDB;

-- ==========================================
-- 6. SUPPLIERS
-- ==========================================

CREATE TABLE suppliers (
    supplier_id INT AUTO_INCREMENT PRIMARY KEY,
    supplier_name VARCHAR(150) NOT NULL,
    contact_person VARCHAR(150),
    phone VARCHAR(30),
    email VARCHAR(150),
    address VARCHAR(255),
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

-- ==========================================
-- 7. BATCHES
-- ==========================================

CREATE TABLE batches (
    batch_id INT AUTO_INCREMENT PRIMARY KEY,
    medicine_id INT NOT NULL,
    batch_number VARCHAR(100) NOT NULL,
    expiry_date DATE NOT NULL,
    purchase_price DECIMAL(12,2) NOT NULL DEFAULT 0,
    selling_price DECIMAL(12,2) NOT NULL DEFAULT 0,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT fk_batches_medicine
        FOREIGN KEY (medicine_id)
        REFERENCES medicines(medicine_id),

    CONSTRAINT uq_medicine_batch
        UNIQUE (medicine_id, batch_number),

    CONSTRAINT chk_batch_prices
        CHECK (purchase_price >= 0 AND selling_price >= 0),

    INDEX idx_batch_expiry (expiry_date)
) ENGINE=InnoDB;

-- ==========================================
-- 8. INVENTORY
-- ==========================================

CREATE TABLE inventory (
    inventory_id INT AUTO_INCREMENT PRIMARY KEY,
    branch_id INT NOT NULL,
    batch_id INT NOT NULL,
    quantity INT NOT NULL DEFAULT 0,
    reserved_quantity INT NOT NULL DEFAULT 0,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        ON UPDATE CURRENT_TIMESTAMP,

    CONSTRAINT fk_inventory_branch
        FOREIGN KEY (branch_id)
        REFERENCES branches(branch_id),

    CONSTRAINT fk_inventory_batch
        FOREIGN KEY (batch_id)
        REFERENCES batches(batch_id),

    CONSTRAINT uq_branch_batch
        UNIQUE (branch_id, batch_id),

    CONSTRAINT chk_inventory_quantity
        CHECK (
            quantity >= 0
            AND reserved_quantity >= 0
            AND reserved_quantity <= quantity
        )
) ENGINE=InnoDB;

-- ==========================================
-- 9. STOCK MOVEMENTS
-- ==========================================

CREATE TABLE stock_movements (
    movement_id BIGINT AUTO_INCREMENT PRIMARY KEY,
    branch_id INT NOT NULL,
    batch_id INT NOT NULL,
    movement_type ENUM(
        'purchase',
        'transfer_in',
        'transfer_out',
        'sale',
        'adjustment',
        'return'
    ) NOT NULL,
    quantity INT NOT NULL,
    reference_type VARCHAR(50),
    reference_id BIGINT,
    performed_by INT,
    notes TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT fk_movements_branch
        FOREIGN KEY (branch_id)
        REFERENCES branches(branch_id),

    CONSTRAINT fk_movements_batch
        FOREIGN KEY (batch_id)
        REFERENCES batches(batch_id),

    CONSTRAINT fk_movements_user
        FOREIGN KEY (performed_by)
        REFERENCES users(user_id),

    CONSTRAINT chk_movement_quantity
        CHECK (quantity > 0),

    INDEX idx_movement_created (created_at),
    INDEX idx_movement_branch (branch_id)
) ENGINE=InnoDB;

-- ==========================================
-- 10. TRANSFERS
-- ==========================================

CREATE TABLE transfers (
    transfer_id BIGINT AUTO_INCREMENT PRIMARY KEY,
    source_branch_id INT NOT NULL,
    destination_branch_id INT NOT NULL,
    requested_by INT NOT NULL,
    approved_by INT NULL,

    status ENUM(
        'pending',
        'approved',
        'rejected',
        'in_transit',
        'completed',
        'cancelled'
    ) NOT NULL DEFAULT 'pending',

    notes TEXT,
    requested_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    approved_at DATETIME NULL,
    completed_at DATETIME NULL,

    CONSTRAINT fk_transfer_source
        FOREIGN KEY (source_branch_id)
        REFERENCES branches(branch_id),

    CONSTRAINT fk_transfer_destination
        FOREIGN KEY (destination_branch_id)
        REFERENCES branches(branch_id),

    CONSTRAINT fk_transfer_requester
        FOREIGN KEY (requested_by)
        REFERENCES users(user_id),

    CONSTRAINT fk_transfer_approver
        FOREIGN KEY (approved_by)
        REFERENCES users(user_id),

    CONSTRAINT chk_transfer_branches
        CHECK (source_branch_id <> destination_branch_id),

    INDEX idx_transfer_status (status)
) ENGINE=InnoDB;

-- ==========================================
-- 11. TRANSFER ITEMS
-- ==========================================

CREATE TABLE transfer_items (
    transfer_item_id BIGINT AUTO_INCREMENT PRIMARY KEY,
    transfer_id BIGINT NOT NULL,
    batch_id INT NOT NULL,
    quantity INT NOT NULL,

    CONSTRAINT fk_transfer_items_transfer
        FOREIGN KEY (transfer_id)
        REFERENCES transfers(transfer_id),

    CONSTRAINT fk_transfer_items_batch
        FOREIGN KEY (batch_id)
        REFERENCES batches(batch_id),

    CONSTRAINT chk_transfer_item_quantity
        CHECK (quantity > 0),

    UNIQUE (transfer_id, batch_id)
) ENGINE=InnoDB;

-- ==========================================
-- 12. PURCHASE ORDERS
-- ==========================================

CREATE TABLE purchases (
    purchase_id BIGINT AUTO_INCREMENT PRIMARY KEY,
    branch_id INT NOT NULL,
    supplier_id INT NOT NULL,
    requested_by INT NOT NULL,
    approved_by INT NULL,

    status ENUM(
        'pending',
        'approved',
        'rejected',
        'ordered',
        'partially_received',
        'received',
        'cancelled'
    ) NOT NULL DEFAULT 'pending',

    total_amount DECIMAL(14,2) NOT NULL DEFAULT 0,
    notes TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    approved_at DATETIME NULL,

    CONSTRAINT fk_purchase_branch
        FOREIGN KEY (branch_id)
        REFERENCES branches(branch_id),

    CONSTRAINT fk_purchase_supplier
        FOREIGN KEY (supplier_id)
        REFERENCES suppliers(supplier_id),

    CONSTRAINT fk_purchase_requester
        FOREIGN KEY (requested_by)
        REFERENCES users(user_id),

    CONSTRAINT fk_purchase_approver
        FOREIGN KEY (approved_by)
        REFERENCES users(user_id),

    CONSTRAINT chk_purchase_total
        CHECK (total_amount >= 0),

    INDEX idx_purchase_status (status)
) ENGINE=InnoDB;

-- ==========================================
-- 13. PURCHASE ITEMS
-- ==========================================

CREATE TABLE purchase_items (
    purchase_item_id BIGINT AUTO_INCREMENT PRIMARY KEY,
    purchase_id BIGINT NOT NULL,
    medicine_id INT NOT NULL,
    quantity INT NOT NULL,
    received_quantity INT NOT NULL DEFAULT 0,
    unit_cost DECIMAL(12,2) NOT NULL,

    CONSTRAINT fk_purchase_items_order
        FOREIGN KEY (purchase_id)
        REFERENCES purchases(purchase_id),

    CONSTRAINT fk_purchase_items_medicine
        FOREIGN KEY (medicine_id)
        REFERENCES medicines(medicine_id),

    CONSTRAINT chk_purchase_item_quantity
        CHECK (
            quantity > 0
            AND received_quantity >= 0
            AND received_quantity <= quantity
            AND unit_cost >= 0
        )
) ENGINE=InnoDB;

-- ==========================================
-- 14. AUDIT LOGS
-- ==========================================

CREATE TABLE audit_logs (
    log_id BIGINT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NULL,
    action VARCHAR(100) NOT NULL,
    entity_type VARCHAR(100) NOT NULL,
    entity_id BIGINT,
    details JSON,
    prev_hash VARCHAR(64) NOT NULL,
    entry_hash VARCHAR(64) NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT fk_audit_user
        FOREIGN KEY (user_id)
        REFERENCES users(user_id),

    INDEX idx_audit_created (created_at),
    INDEX idx_audit_entry_hash (entry_hash)
) ENGINE=InnoDB;

-- ==========================================
-- 15. SALES INVOICES
-- ==========================================

CREATE TABLE sales (
    sale_id BIGINT AUTO_INCREMENT PRIMARY KEY,
    branch_id INT NOT NULL,
    sold_by INT NOT NULL,
    total_amount DECIMAL(14,2) NOT NULL DEFAULT 0,
    notes TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT fk_sales_branch
        FOREIGN KEY (branch_id)
        REFERENCES branches(branch_id),

    CONSTRAINT fk_sales_user
        FOREIGN KEY (sold_by)
        REFERENCES users(user_id),

    CONSTRAINT chk_sales_total
        CHECK (total_amount >= 0),

    INDEX idx_sales_branch_created (branch_id, created_at)
) ENGINE=InnoDB;

-- ==========================================
-- 16. SALE ITEMS
-- ==========================================

CREATE TABLE sale_items (
    sale_item_id BIGINT AUTO_INCREMENT PRIMARY KEY,
    sale_id BIGINT NOT NULL,
    batch_id INT NOT NULL,
    quantity INT NOT NULL,
    unit_price DECIMAL(12,2) NOT NULL,
    line_total DECIMAL(14,2) NOT NULL,

    CONSTRAINT fk_sale_items_sale
        FOREIGN KEY (sale_id)
        REFERENCES sales(sale_id),

    CONSTRAINT fk_sale_items_batch
        FOREIGN KEY (batch_id)
        REFERENCES batches(batch_id),

    CONSTRAINT chk_sale_item_qty
        CHECK (quantity > 0 AND unit_price >= 0 AND line_total >= 0)
) ENGINE=InnoDB;

-- ==========================================
-- 17. AI RECOMMENDATIONS
-- ==========================================

CREATE TABLE ai_recommendations (
    recommendation_id BIGINT AUTO_INCREMENT PRIMARY KEY,
    recommendation_type ENUM('transfer', 'purchase') NOT NULL,
    target_branch_id INT NOT NULL,
    source_branch_id INT NULL,
    medicine_id INT NOT NULL,
    recommended_quantity INT NOT NULL,
    estimated_daily_demand DECIMAL(10,2) DEFAULT 0,
    current_stock_snapshot INT DEFAULT 0,
    confidence_score DECIMAL(5,2) NULL,
    reason TEXT NOT NULL,
    validation_notes TEXT,
    agent_name VARCHAR(100) NOT NULL DEFAULT 'Agent 3 - Validation',
    status ENUM('pending', 'approved', 'rejected', 'executed', 'expired') NOT NULL DEFAULT 'pending',
    reviewed_by INT NULL,
    reviewed_at DATETIME NULL,
    executed_entity_type VARCHAR(50) NULL,
    executed_entity_id BIGINT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT fk_rec_target_branch
        FOREIGN KEY (target_branch_id)
        REFERENCES branches(branch_id),

    CONSTRAINT fk_rec_source_branch
        FOREIGN KEY (source_branch_id)
        REFERENCES branches(branch_id),

    CONSTRAINT fk_rec_medicine
        FOREIGN KEY (medicine_id)
        REFERENCES medicines(medicine_id),

    CONSTRAINT fk_rec_reviewer
        FOREIGN KEY (reviewed_by)
        REFERENCES users(user_id),

    CONSTRAINT chk_rec_quantity
        CHECK (recommended_quantity > 0),

    INDEX idx_rec_status (status),
    INDEX idx_rec_target_branch (target_branch_id)
) ENGINE=InnoDB;

-- ==========================================
-- 18. NOTIFICATIONS
-- ==========================================

CREATE TABLE notifications (
    notification_id BIGINT AUTO_INCREMENT PRIMARY KEY,
    branch_id INT NULL,
    user_id INT NULL,
    role_name VARCHAR(50) NULL,
    title VARCHAR(200) NOT NULL,
    message TEXT NOT NULL,
    entity_type VARCHAR(100) NULL,
    entity_id BIGINT NULL,
    is_read BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT fk_notif_branch
        FOREIGN KEY (branch_id)
        REFERENCES branches(branch_id),

    CONSTRAINT fk_notif_user
        FOREIGN KEY (user_id)
        REFERENCES users(user_id),

    INDEX idx_notif_branch_read (branch_id, is_read),
    INDEX idx_notif_user_read (user_id, is_read)
) ENGINE=InnoDB;

-- ==========================================
-- END OF DATABASE SCHEMA
-- ==========================================
