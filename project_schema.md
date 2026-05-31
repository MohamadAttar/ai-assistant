# Project: AI Assistant - Node.js Migration

## 1. Project Overview
- **Name:** AI Assistant — A Coding Education Platform
- **Architecture/Stack:** Node.js, Express.js, Knex.js (Query Builder), MySQL (via `mysql2`), EJS (View Engine).
- **Core Features:** User management, code snippet management, AI-powered code reviews, interactive game/quiz platform with questions and attempts, achievement/badge system, and activity logging.

## 2. Database Schema (Tables & Columns)

### `users`
Represents the users of the platform (students, admins).
- `user_id` (Primary Key, Increments)
- `full_name` (String 100, Not Null)
- `email` (String 100, Not Null, Unique)
- `password` (String 255, Not Null) - Hashed
- `role` (Enum: ['member', 'admin'], Default: 'member')
- `total_points` (Integer, Unsigned, Default: 0)
- `total_solved` (Integer, Unsigned, Default: 0)
- `current_streak` (Integer, Unsigned, Default: 0)
- `best_streak` (Integer, Unsigned, Default: 0)
- `created_at` (Datetime, Default: Now)
- `updated_at` (Datetime, Default: On Update Current Timestamp)

### `languages`
Supported programming languages in the platform.
- `language_id` (Primary Key, Increments)
- `name` (String 50, Not Null, Unique)
- `description` (Text)

### `codes`
User-submitted code snippets.
- `code_id` (Primary Key, Increments)
- `user_id` (Foreign Key -> `users.user_id`, Unsigned, Not Null, On Delete CASCADE)
- `title` (String 100, Not Null)
- `language` (String 50, Not Null)
- `description` (Text)
- `code_content` (LONGTEXT, Not Null)
- `is_public` (Boolean, Default: False)
- `views` (Integer, Unsigned, Default: 0)
- `created_at` (Datetime, Default: Now)
- `updated_at` (Datetime, Default: On Update Current Timestamp)
- *Indexes:* `user_id`, `language`

### `code_reviews`
Records of AI code reviews performed on user code.
- `review_id` (Primary Key, Increments)
- `user_id` (Foreign Key -> `users.user_id`, Unsigned, Not Null, On Delete CASCADE)
- `code_id` (Foreign Key -> `codes.code_id`, Unsigned, Nullable, On Delete SET NULL)
- `language` (String 50, Not Null)
- `code_input` (LONGTEXT, Not Null)
- `ai_feedback` (LONGTEXT, Not Null)
- `rating` (Integer, Nullable)
- `review_status` (Enum: ['pending', 'completed', 'archived'], Default: 'completed')
- `created_at` (Datetime, Default: Now)
- `updated_at` (Datetime, Default: On Update Current Timestamp)
- *Indexes:* `user_id`, `code_id`, `review_status`

### `game_questions`
Coding challenges or game questions.
- `question_id` (Primary Key, Increments)
- `title` (String 150, Not Null)
- `description` (Text, Not Null)
- `sample_input` (Text)
- `sample_output` (Text)
- `test_cases` (JSON, Not Null)
- `hints` (JSON)
- `points` (Integer, Unsigned, Default: 100)
- `difficulty_level` (Enum: ['easy', 'medium', 'hard'], Default: 'medium')
- `category` (String 100)
- `time_limit` (Integer, Unsigned, Default: 60)
- `code_input` (LONGTEXT) - *starter code template*
- `successful_attempts` (Integer, Unsigned, Default: 0)
- `total_attempts` (Integer, Unsigned, Default: 0)
- `created_at` (Datetime, Default: Now)
- `updated_at` (Datetime, Default: On Update Current Timestamp)

### `game_attempts`
Records of a user attempting a game question.
- `attempt_id` (Primary Key, Increments)
- `user_id` (Foreign Key -> `users.user_id`, Unsigned, Not Null, On Delete CASCADE)
- `question_id` (Foreign Key -> `game_questions.question_id`, Unsigned, Not Null, On Delete CASCADE)
- `code_submitted` (LONGTEXT, Not Null)
- `score` (Integer, Unsigned, Default: 0)
- `status` (Enum: ['correct', 'incorrect'], Default: 'incorrect')
- `passed_tests` (Integer, Unsigned, Default: 0)
- `total_tests` (Integer, Unsigned, Default: 0)
- `execution_time` (Decimal(10,3), Default: 0.000)
- `memory_used` (Integer, Unsigned, Default: 0)
- `attempt_number` (Integer, Unsigned, Default: 1)
- `attempt_time` (Datetime, Default: Now)
- *Indexes:* `user_id`, `question_id`

### `user_achievements`
Badges and achievements earned by users.
- `achievement_id` (Primary Key, Increments)
- `user_id` (Foreign Key -> `users.user_id`, Unsigned, Not Null, On Delete CASCADE)
- `badge_type` (String 100, Not Null)
- `badge_name` (String 150, Not Null)
- `badge_description` (Text)
- `badge_icon` (String 100)
- `badge_color` (String 7, Default: '#6366f1')
- `progress` (Integer, Unsigned, Default: 0)
- `progress_target` (Integer, Unsigned, Default: 100)
- `is_earned` (Boolean, Default: False)
- `earned_date` (Datetime, Nullable)
- `created_at` (Datetime, Default: Now)
- `updated_at` (Datetime, Default: On Update Current Timestamp)
- *Constraints:* Unique index on `['user_id', 'badge_type']` named `unique_badge`.
- *Indexes:* `user_id`, `badge_type`, `is_earned`

### `activity_log`
Tracks user actions across the platform for logging/auditing.
- `log_id` (Primary Key, Increments)
- `user_id` (Foreign Key -> `users.user_id`, Unsigned, Not Null, On Delete CASCADE)
- `action` (String 255, Not Null)
- `page_name` (String 100)
- `details` (LONGTEXT)
- `ip_address` (String 45)
- `created_at` (Datetime, Default: Now)
- *Indexes:* `user_id`, `created_at`

## 3. Entity Relationships Summary

### One-to-Many Relationships
- **User (1) to Codes (M):** A user can have many code snippets. (`codes.user_id` references `users.user_id`)
- **User (1) to Code Reviews (M):** A user can request many AI code reviews. (`code_reviews.user_id` references `users.user_id`)
- **User (1) to Game Attempts (M):** A user can make multiple attempts at game questions. (`game_attempts.user_id` references `users.user_id`)
- **User (1) to User Achievements (M):** A user can earn many achievements. (`user_achievements.user_id` references `users.user_id`)
- **User (1) to Activity Logs (M):** A user's actions generate many activity logs. (`activity_log.user_id` references `users.user_id`)
- **Code (1) to Code Reviews (M):** A specific code snippet can have multiple AI reviews. (`code_reviews.code_id` references `codes.code_id`)
- **Game Question (1) to Game Attempts (M):** A specific game question can have multiple attempts by various users. (`game_attempts.question_id` references `game_questions.question_id`)

### Standalone Entities
- **Languages:** Independent lookup table, referenced loosely by name in `codes` and `code_reviews` (not enforcing a hard foreign key but logically related).
