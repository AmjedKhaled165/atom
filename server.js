/**
 * Lead Generation Tool - VPS Server
 * Express + Socket.io server with Web UI
 */

require('dotenv').config();

const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const { runPipeline, getActiveRuns } = require('./services/pipeline');
const { getSavedLeads } = require('./services/sheets');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

// Middleware
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, 'public')));

// =============================================
// API Routes
// =============================================

// Get all leads from Google Sheets
app.get('/api/leads', async (req, res) => {
  try {
    const leads = await getSavedLeads();
    res.json({ success: true, leads, count: leads.length });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Start a new lead generation run
app.post('/api/generate', async (req, res) => {
  const { myService, searchTerm, location, advancedSettings } = req.body;

  if (!searchTerm || !location) {
    return res.status(400).json({ success: false, error: 'Search term and location are required' });
  }

  // Emit progress via Socket.io
  const emitProgress = (update) => {
    io.emit('progress', update);
  };

  // Start pipeline in background (don't await)
  res.json({ success: true, message: 'Pipeline started', searchTerm, location });

  try {
    const result = await runPipeline(myService, searchTerm, location, advancedSettings, emitProgress);
    io.emit('pipeline-complete', result);
  } catch (err) {
    io.emit('pipeline-error', { error: err.message });
  }
});

// Get active pipeline runs
app.get('/api/status', (req, res) => {
  res.json({ success: true, runs: getActiveRuns() });
});

// Serve the main page
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// =============================================
// Socket.io Connection
// =============================================
io.on('connection', (socket) => {
  console.log(`[Socket] Client connected: ${socket.id}`);
  socket.on('disconnect', () => {
    console.log(`[Socket] Client disconnected: ${socket.id}`);
  });
});

// =============================================
// Start Server
// =============================================
const PORT = process.env.PORT || 3000;
server.listen(PORT, '0.0.0.0', () => {
  console.log(`\n🚀 Lead Gen Tool running at http://localhost:${PORT}`);
  console.log(`📋 API: http://localhost:${PORT}/api/leads`);
  console.log(`⚡ Socket.io: Connected\n`);
});
