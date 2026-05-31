'use strict';
const bcrypt = require('bcryptjs');

exports.seed = async function (knex) {
  const pw = await bcrypt.hash('pass12345', 12);
  await knex.raw('SET FOREIGN_KEY_CHECKS = 0');
  for (const t of ['activity_log','user_achievements','game_attempts','code_reviews','codes','game_questions','languages','users']) await knex(t).truncate();
  await knex.raw('SET FOREIGN_KEY_CHECKS = 1');

  await knex('users').insert([
    { user_id: 1, full_name: 'Admin User',  email: 'admin@example.com', password: pw, role: 'admin' },
    { user_id: 2, full_name: 'John Doe',    email: 'john@example.com',  password: pw, role: 'member' },
    { user_id: 3, full_name: 'Jane Smith',  email: 'jane@example.com',  password: pw, role: 'member' },
  ]);
  await knex('languages').insert([
    { name: 'Java', description: 'A versatile, object-oriented programming language' },
    { name: 'Python', description: 'A high-level, interpreted programming language' },
    { name: 'C++', description: 'A powerful general-purpose programming language' },
    { name: 'JavaScript', description: 'A lightweight, interpreted scripting language' },
    { name: 'PHP', description: 'A server-side scripting language for web development' },
  ]);
  await knex('game_questions').insert([
    { question_id: 1, title: 'Hello World', description: 'Print "Hello, World!" to the console.', sample_output: 'Hello, World!', test_cases: JSON.stringify([{ input: '', expected_output: 'Hello, World!' }]), hints: JSON.stringify(['Use print() in Python']), points: 50, difficulty_level: 'easy', category: 'Basics', time_limit: 30 },
    { question_id: 2, title: 'Sum of Two Numbers', description: 'Read two integers and print their sum.', sample_input: '5 3', sample_output: '8', test_cases: JSON.stringify([{ input: '5 3', expected_output: '8' }, { input: '10 20', expected_output: '30' }]), hints: JSON.stringify(['Use input().split() in Python']), points: 100, difficulty_level: 'medium', category: 'Math', time_limit: 60 },
  ]);
  await knex('codes').insert([
    { code_id: 1, user_id: 2, title: 'Quick Sort', language: 'Java', description: 'Quick sort implementation', code_content: 'public class QuickSort { /* ... */ }', is_public: true, views: 10 },
    { code_id: 2, user_id: 2, title: 'Python Basics', language: 'Python', description: 'Simple script', code_content: 'print("Hello Python")', is_public: true, views: 5 },
  ]);
  await knex('code_reviews').insert([
    { review_id: 1, user_id: 1, code_id: 1, language: 'Java', code_input: 'public class QuickSort { ... }', ai_feedback: '## Review\n\nGood implementation. Add null checks.', rating: 8, review_status: 'completed' },
  ]);
  await knex('game_attempts').insert([
    { attempt_id: 1, user_id: 2, question_id: 1, code_submitted: 'System.out.println("Hello, World!");', score: 50, status: 'correct', passed_tests: 1, total_tests: 1, execution_time: 0.150, memory_used: 256, attempt_number: 1 },
  ]);
  await knex('user_achievements').insert([
    { achievement_id: 1, user_id: 2, badge_type: 'first_solve', badge_name: 'First Blood', badge_description: 'Solve your first challenge', badge_icon: 'fas fa-flag', badge_color: '#ff6b6b', progress: 1, progress_target: 1, is_earned: true, earned_date: knex.fn.now() },
  ]);
  await knex('activity_log').insert([
    { log_id: 1, user_id: 1, action: 'Login', page_name: 'login', details: 'Admin logged in', ip_address: '127.0.0.1' },
  ]);
};
