-- ==========================================
-- Migration 002: Sales Invoices, AI Recommendations, Notifications
-- Safe & Idempotent (CREATE TABLE IF NOT EXISTS)
-- ==========================================

USE pharmacy_inventory;

-- 15. SALES INVOICES
CREATE TABLE IF NOT EXISTS sales (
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

-- 16. SALE ITEMS
CREATE TABLE IF NOT EXISTS sale_items (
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

-- 17. AI RECOMMENDATIONS (Submitted by Agent 2 / validated by Agent 3)
CREATE TABLE IF NOT EXISTS ai_recommendations (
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

-- 18. NOTIFICATIONS
CREATE TABLE IF NOT EXISTS notifications (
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
