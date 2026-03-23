const express = require('express');
const cors    = require('cors');
const { MongoClient, ObjectId } = require('mongodb');
require('dotenv').config();

const app = express();

app.use(cors({ origin: process.env.CLIENT_URL || 'http://localhost:5173' }));
app.use(express.json());

// ── MongoDB ──────────────────────────────────────────────
const MONGO_URI   = process.env.MONGO_URI || 'mongodb://localhost:27017';
const DB_NAME     = process.env.DB_NAME   || 'qa_exam';
const ADMIN_PHONE = process.env.ADMIN_PHONE || '01700000000'; // hardcoded admin

const client = new MongoClient(MONGO_URI);
let db;

async function connectDB() {
  await client.connect();
  db = client.db(DB_NAME);
  console.log(`✅ MongoDB connected — "${DB_NAME}"`);
}

const isValidId = (id) => ObjectId.isValid(id);

const col      = (name) => { if (!db) throw new Error('DB not connected'); return db.collection(name); };
const qCol     = () => col('questions');
const phoneCol = () => col('phones');
const stuCol   = () => col('students');
const examCol  = () => col('exam_results');
const subCol   = () => col('subjects');

// ══════════════════════════════════════════════════════════
// PHONE / ACCESS SYSTEM
// ══════════════════════════════════════════════════════════

// Validate a phone number (returns role: 'admin' | 'student' | null)
app.post('/api/auth/validate', async (req, res) => {
  try {
    const { phone } = req.body;
    if (!phone) return res.status(400).json({ error: 'Phone required' });

    const cleaned = phone.replace(/\s+/g, '').trim();

    // Check hardcoded admin first
    if (cleaned === ADMIN_PHONE) {
      return res.json({ valid: true, role: 'admin', phone: cleaned });
    }

    // Check DB phones
    const found = await phoneCol().findOne({ phone: cleaned });
    if (found) {
      return res.json({ valid: true, role: 'student', phone: cleaned, name: found.name || null });
    }

    res.json({ valid: false });
  } catch (err) {
    console.error('POST /api/auth/validate:', err);
    res.status(500).json({ error: 'Validation failed' });
  }
});

// GET all phones (admin only — client enforces, server trusts)
app.get('/api/phones', async (req, res) => {
  try {
    const phones = await phoneCol().find({}).sort({ createdAt: 1 }).toArray();
    res.json(phones);
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch phones' });
  }
});

// POST add phone
app.post('/api/phones', async (req, res) => {
  try {
    const { phone, name } = req.body;
    if (!phone) return res.status(400).json({ error: 'Phone required' });

    const cleaned = phone.replace(/\s+/g, '').trim();
    if (cleaned === ADMIN_PHONE) return res.status(400).json({ error: 'Cannot add admin number' });

    const exists = await phoneCol().findOne({ phone: cleaned });
    if (exists) return res.status(409).json({ error: 'Phone already exists' });

    const doc = { phone: cleaned, name: name?.trim() || '', createdAt: new Date() };
    const result = await phoneCol().insertOne(doc);
    res.status(201).json({ _id: result.insertedId, ...doc });
  } catch (err) {
    res.status(500).json({ error: 'Failed to add phone' });
  }
});

// PUT update phone name
app.put('/api/phones/:id', async (req, res) => {
  try {
    if (!isValidId(req.params.id)) return res.status(400).json({ error: 'Invalid ID' });
    const { name, phone } = req.body;
    const update = { $set: { updatedAt: new Date() } };
    if (name !== undefined) update.$set.name = name.trim();
    if (phone !== undefined) update.$set.phone = phone.replace(/\s+/g, '').trim();

    const result = await phoneCol().findOneAndUpdate(
      { _id: new ObjectId(req.params.id) },
      update,
      { returnDocument: 'after' }
    );
    if (!result) return res.status(404).json({ error: 'Phone not found' });
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: 'Failed to update phone' });
  }
});

// DELETE phone
app.delete('/api/phones/:id', async (req, res) => {
  try {
    if (!isValidId(req.params.id)) return res.status(400).json({ error: 'Invalid ID' });
    const result = await phoneCol().deleteOne({ _id: new ObjectId(req.params.id) });
    if (result.deletedCount === 0) return res.status(404).json({ error: 'Not found' });
    res.json({ message: 'Deleted' });
  } catch (err) {
    res.status(500).json({ error: 'Failed to delete phone' });
  }
});

// ══════════════════════════════════════════════════════════
// STUDENTS & MARKS LEADERBOARD
// ══════════════════════════════════════════════════════════

app.get('/api/students', async (req, res) => {
  try {
    const students = await stuCol().find({}).sort({ mark: -1 }).toArray();
    // attach rank
    const ranked = students.map((s, i) => ({ ...s, rank: i + 1 }));
    res.json(ranked);
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch students' });
  }
});

app.post('/api/students', async (req, res) => {
  try {
    const { name, mark, comment } = req.body;
    if (!name || mark === undefined) return res.status(400).json({ error: 'Name and mark required' });
    const doc = {
      name: name.trim(),
      mark: Number(mark),
      comment: comment?.trim() || '',
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    const result = await stuCol().insertOne(doc);
    res.status(201).json({ _id: result.insertedId, ...doc });
  } catch (err) {
    res.status(500).json({ error: 'Failed to add student' });
  }
});

app.put('/api/students/:id', async (req, res) => {
  try {
    if (!isValidId(req.params.id)) return res.status(400).json({ error: 'Invalid ID' });
    const { name, mark, comment } = req.body;
    const $set = { updatedAt: new Date() };
    if (name    !== undefined) $set.name    = name.trim();
    if (mark    !== undefined) $set.mark    = Number(mark);
    if (comment !== undefined) $set.comment = comment.trim();

    const result = await stuCol().findOneAndUpdate(
      { _id: new ObjectId(req.params.id) },
      { $set },
      { returnDocument: 'after' }
    );
    if (!result) return res.status(404).json({ error: 'Student not found' });
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: 'Failed to update student' });
  }
});

app.delete('/api/students/:id', async (req, res) => {
  try {
    if (!isValidId(req.params.id)) return res.status(400).json({ error: 'Invalid ID' });
    const result = await stuCol().deleteOne({ _id: new ObjectId(req.params.id) });
    if (result.deletedCount === 0) return res.status(404).json({ error: 'Not found' });
    res.json({ message: 'Deleted' });
  } catch (err) {
    res.status(500).json({ error: 'Failed to delete student' });
  }
});

// ══════════════════════════════════════════════════════════
// QUESTIONS (existing, unchanged)
// ══════════════════════════════════════════════════════════

app.get('/api/questions', async (req, res) => {
  try {
    const { topic } = req.query;
    const filter = topic && topic !== 'All' ? { topic } : {};
    const docs = await qCol().find(filter).sort({ topic: 1, createdAt: -1 }).toArray();
    res.json(docs);
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch questions' });
  }
});

app.get('/api/topics', async (req, res) => {
  try {
    const topics = await qCol().distinct('topic');
    res.json(topics.filter(Boolean).sort());
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch topics' });
  }
});

app.post('/api/questions', async (req, res) => {
  try {
    const { question, answer, topic, imageUrl } = req.body;
    if (!question || !answer) return res.status(400).json({ error: 'Question and answer required' });
    const doc = {
      question:  question.trim(),
      answer:    answer.trim(),
      topic:     (topic || 'General').trim(),
      imageUrl:  imageUrl?.trim() || '',
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    const result = await qCol().insertOne(doc);
    res.status(201).json({ _id: result.insertedId, ...doc });
  } catch (err) {
    res.status(500).json({ error: 'Failed to save question' });
  }
});

app.put('/api/questions/:id', async (req, res) => {
  try {
    if (!isValidId(req.params.id)) return res.status(400).json({ error: 'Invalid ID' });
    const { question, answer, topic, imageUrl } = req.body;
    if (!question || !answer) return res.status(400).json({ error: 'Question and answer required' });
    const result = await qCol().findOneAndUpdate(
      { _id: new ObjectId(req.params.id) },
      { $set: { question: question.trim(), answer: answer.trim(), topic: (topic || 'General').trim(), imageUrl: imageUrl?.trim() || '', updatedAt: new Date() } },
      { returnDocument: 'after' }
    );
    if (!result) return res.status(404).json({ error: 'Not found' });
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: 'Failed to update question' });
  }
});

app.delete('/api/questions/:id', async (req, res) => {
  try {
    if (!isValidId(req.params.id)) return res.status(400).json({ error: 'Invalid ID' });
    const result = await qCol().deleteOne({ _id: new ObjectId(req.params.id) });
    if (result.deletedCount === 0) return res.status(404).json({ error: 'Not found' });
    res.json({ message: 'Deleted', id: req.params.id });
  } catch (err) {
    res.status(500).json({ error: 'Failed to delete question' });
  }
});

// ══════════════════════════════════════════════════════════
// EXAM RESULTS — save score linked to phone number
// ══════════════════════════════════════════════════════════

// POST save exam result
app.post('/api/exam-results', async (req, res) => {
  try {
    const { phone, name, score, total, questionCount, timeTaken, subject } = req.body;
    if (!phone || score === undefined || !questionCount) {
      return res.status(400).json({ error: 'phone, score, questionCount required' });
    }
    const doc = {
      phone,
      name:          name?.trim() || 'Unknown',
      score:         Number(score),
      total:         Number(total || questionCount),
      questionCount: Number(questionCount), // 10 | 20 | 30 | 40 | 50
      percentage:    Math.round((Number(score) / Number(total || questionCount)) * 100),
      timeTaken:     timeTaken || null,
      subject:       subject || 'general',
      createdAt:     new Date(),
    };
    const result = await examCol().insertOne(doc);
    res.status(201).json({ _id: result.insertedId, ...doc });
  } catch (err) {
    res.status(500).json({ error: 'Failed to save result' });
  }
});

// GET leaderboard for a specific questionCount (10/20/30/40/50)
// Returns best score per phone for that category
app.get('/api/exam-results/leaderboard/:count', async (req, res) => {
  try {
    const count = Number(req.params.count);
    if (![10, 20, 30, 40, 50].includes(count)) {
      return res.status(400).json({ error: 'Count must be 10, 20, 30, 40, or 50' });
    }

    // Aggregate: best score per phone in this category
    const results = await examCol().aggregate([
      { $match: { questionCount: count } },
      { $sort:  { percentage: -1, timeTaken: 1, createdAt: 1 } },
      { $group: {
          _id:          '$phone',
          name:         { $first: '$name' },
          score:        { $first: '$score' },
          total:        { $first: '$total' },
          percentage:   { $first: '$percentage' },
          timeTaken:    { $first: '$timeTaken' },
          attempts:     { $sum: 1 },
          lastAttempt:  { $max: '$createdAt' },
        }
      },
      { $sort: { percentage: -1, timeTaken: 1 } },
      { $limit: 50 },
    ]).toArray();

    const ranked = results.map((r, i) => ({ ...r, phone: r._id, rank: i + 1 }));
    res.json(ranked);
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch leaderboard' });
  }
});

// ══════════════════════════════════════════════════════════
// SUBJECT LIST (dynamic tab management)

app.get('/api/subject-list', async (req, res) => {
  try {
    const list = await col('subject_list').find({}).sort({ order: 1, createdAt: 1 }).toArray();
    res.json(list);
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch subject list' });
  }
});

app.post('/api/subject-list', async (req, res) => {
  try {
    const { name, emoji, slug } = req.body;
    if (!name || !slug) return res.status(400).json({ error: 'name and slug required' });
    const cleanSlug = slug.toLowerCase().replace(/[^a-z0-9_-]/g, '');
    const exists = await col('subject_list').findOne({ slug: cleanSlug });
    if (exists) return res.status(409).json({ error: 'slug already exists' });
    const count = await col('subject_list').countDocuments();
    const doc = { name: name.trim(), emoji: emoji?.trim() || '📚', slug: cleanSlug, order: count, createdAt: new Date() };
    const result = await col('subject_list').insertOne(doc);
    res.status(201).json({ _id: result.insertedId, ...doc });
  } catch (err) {
    res.status(500).json({ error: 'Failed to add subject' });
  }
});

app.put('/api/subject-list/:id', async (req, res) => {
  try {
    if (!isValidId(req.params.id)) return res.status(400).json({ error: 'Invalid ID' });
    const { name, emoji, order } = req.body;
    const $set = { updatedAt: new Date() };
    if (name  !== undefined) $set.name  = name.trim();
    if (emoji !== undefined) $set.emoji = emoji.trim();
    if (order !== undefined) $set.order = Number(order);
    const result = await col('subject_list').findOneAndUpdate(
      { _id: new ObjectId(req.params.id) },
      { $set },
      { returnDocument: 'after' }
    );
    if (!result) return res.status(404).json({ error: 'Not found' });
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: 'Failed to update subject' });
  }
});

app.delete('/api/subject-list/:id', async (req, res) => {
  try {
    if (!isValidId(req.params.id)) return res.status(400).json({ error: 'Invalid ID' });
    const result = await col('subject_list').deleteOne({ _id: new ObjectId(req.params.id) });
    if (result.deletedCount === 0) return res.status(404).json({ error: 'Not found' });
    res.json({ message: 'Deleted' });
  } catch (err) {
    res.status(500).json({ error: 'Failed to delete subject' });
  }
});

// SUBJECT PANELS (dynamic)
// ══════════════════════════════════════════════════════════

// GET subject data (students CT marks + resources)
app.get('/api/subjects/:subject', async (req, res) => {
  try {
    const { subject } = req.params;
    const doc = await subCol().findOne({ subject: subject.toLowerCase() });
    res.json(doc || { subject, ctMarks: [], resources: [], comment: '' });
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch subject' });
  }
});

// PUT update subject data (admin only — client enforces)
app.put('/api/subjects/:subject', async (req, res) => {
  try {
    const { subject } = req.params;
    const { ctMarks, resources, comment } = req.body;
    const $set = { subject: subject.toLowerCase(), updatedAt: new Date() };
    if (ctMarks   !== undefined) $set.ctMarks   = ctMarks;
    if (resources !== undefined) $set.resources = resources;
    if (comment   !== undefined) $set.comment   = comment.trim();

    const result = await subCol().findOneAndUpdate(
      { subject: subject.toLowerCase() },
      { $set, $setOnInsert: { createdAt: new Date() } },
      { upsert: true, returnDocument: 'after' }
    );
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: 'Failed to update subject' });
  }
});

// POST add CT mark entry for a student in a subject
app.post('/api/subjects/:subject/ct', async (req, res) => {
  try {
    const { subject } = req.params;
    const { studentName, ctNumber, mark, outOf, comment } = req.body;
    if (!studentName || ctNumber === undefined || mark === undefined) {
      return res.status(400).json({ error: 'studentName, ctNumber, mark required' });
    }
    const entry = {
      id:          new ObjectId().toString(),
      studentName: studentName.trim(),
      ctNumber:    ctNumber,
      mark:        Number(mark),
      outOf:       Number(outOf || 25),
      comment:     comment?.trim() || '',
      createdAt:   new Date(),
    };
    await subCol().updateOne(
      { subject: subject.toLowerCase() },
      { $push: { ctMarks: entry }, $set: { updatedAt: new Date() }, $setOnInsert: { createdAt: new Date() } },
      { upsert: true }
    );
    res.status(201).json(entry);
  } catch (err) {
    res.status(500).json({ error: 'Failed to add CT mark' });
  }
});

// DELETE CT mark entry
app.delete('/api/subjects/:subject/ct/:entryId', async (req, res) => {
  try {
    const { subject, entryId } = req.params;
    await subCol().updateOne(
      { subject: subject.toLowerCase() },
      { $pull: { ctMarks: { id: entryId } } }
    );
    res.json({ message: 'Deleted' });
  } catch (err) {
    res.status(500).json({ error: 'Failed to delete CT mark' });
  }
});

// ══════════════════════════════════════════════════════════
// HEALTH
// ══════════════════════════════════════════════════════════

app.get('/api/health', async (req, res) => {
  try {
    await db.command({ ping: 1 });
    res.json({ status: 'ok', mongo: 'connected', database: DB_NAME });
  } catch {
    res.status(500).json({ status: 'error', mongo: 'disconnected' });
  }
});

// ── Start ────────────────────────────────────────────────
const PORT = process.env.PORT || 5000;
connectDB()
  .then(() => app.listen(PORT, () => console.log(`🚀 Server on http://localhost:${PORT}`)))
  .catch((err) => { console.error('❌ MongoDB failed:', err); process.exit(1); });