-- ==========================================
-- AI PHARMACY INVENTORY SYSTEM
-- Initial Seed Data (Idempotent)
-- ==========================================

USE pharmacy_inventory;

-- Default system roles
INSERT IGNORE INTO roles (role_id, role_name, description) VALUES
    (1, 'admin', 'System Administrator'),
    (2, 'manager', 'Branch Manager'),
    (3, 'pharmacist', 'Pharmacist'),
    (4, 'inventory_staff', 'Inventory Staff');

-- Default main branch
INSERT IGNORE INTO branches (branch_id, branch_name, branch_code, is_active) VALUES
    (1, 'Main Branch', 'MAIN-001', TRUE);

-- ==========================================
-- OPTIONAL: Read-Only DB Account for the 3 AI Agents (Run as MySQL root)
-- Matches the Project Overview rule: Agents have read-only access and
-- cannot INSERT, UPDATE, or DELETE inventory records.
-- ==========================================
-- CREATE USER IF NOT EXISTS 'ai_agents_ro'@'localhost' IDENTIFIED BY 'CHANGE_ME_STRONG_PASSWORD';
-- GRANT SELECT ON pharmacy_inventory.* TO 'ai_agents_ro'@'localhost';
-- FLUSH PRIVILEGES;
