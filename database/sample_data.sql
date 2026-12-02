-- Run after schema.sql: psql -d task_manager -v ON_ERROR_STOP=1 -f database/sample_data.sql
-- Local demonstration password: Student123! The stored value below is a PHP bcrypt hash.
-- Existing accounts and records are preserved. Repeating this script skips existing examples.
BEGIN;

INSERT INTO categories (category_name) VALUES ('School'), ('Work'), ('Personal')
ON CONFLICT (category_name) DO NOTHING;

INSERT INTO users (username, email, password_hash) VALUES
    ('zin', 'zin@email.com', '$2y$12$oIPrl/i9yXOdenmx0aIEB.VecbBfXt8zNk9FIjAn7Nhb.WSecbRA6'),
    ('john', 'john@email.com', '$2y$12$oIPrl/i9yXOdenmx0aIEB.VecbBfXt8zNk9FIjAn7Nhb.WSecbRA6')
ON CONFLICT (email) DO NOTHING;

-- Look up generated user/category IDs instead of assuming identity values start at 1.
-- VALUES supplies the five representative tasks from M1 as rows for INSERT ... SELECT.
INSERT INTO tasks (user_id, category_id, title, description, status)
SELECT users.user_id, categories.category_id, examples.title, examples.description, examples.status
FROM (VALUES
    ('zin@email.com', 'School', 'Finish CSC 350 Project', 'Complete the M2 backend and prototype.', 'Incomplete'),
    ('zin@email.com', 'School', 'Study for Midterm', 'Review the course notes.', 'Completed'),
    ('zin@email.com', 'Work', 'Finish Work Schedule', 'Prepare next week''s schedule.', 'Incomplete'),
    ('john@email.com', 'Personal', 'Buy Groceries', 'Buy items on the shopping list.', 'Completed'),
    ('john@email.com', 'School', 'Finish Homework', 'Complete the assigned exercises.', 'Incomplete')
) AS examples(email, category_name, title, description, status)
JOIN users ON users.email = examples.email
JOIN categories ON categories.category_name = examples.category_name
WHERE NOT EXISTS (
    SELECT 1 FROM tasks WHERE tasks.user_id = users.user_id AND tasks.title = examples.title
);

COMMIT;
