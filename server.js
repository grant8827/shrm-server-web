const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const pool = require('./db/pool');
require('dotenv').config();

const app = express();
const PORT = process.env.PORT || 8080;

const ensureRequestAppointmentSchema = async () => {
  // Keep production writable even if older DB revisions are deployed.
  await pool.query(`
    CREATE TABLE IF NOT EXISTS request_appointment (
      id                SERIAL PRIMARY KEY,
      first_name        VARCHAR(100)  NOT NULL,
      last_name         VARCHAR(100)  NOT NULL,
      email             VARCHAR(255)  NOT NULL,
      phone             VARCHAR(50),
      service_type      VARCHAR(100)  NOT NULL,
      appointment_date  DATE          NOT NULL,
      start_time        TIME          NOT NULL,
      end_time          TIME,
      duration          INTEGER       DEFAULT 60,
      status            VARCHAR(50)   NOT NULL DEFAULT 'scheduled',
      session_type      VARCHAR(50)   NOT NULL DEFAULT 'in-person',
      location          VARCHAR(255)  DEFAULT 'SHRM Office',
      client_notes      TEXT,
      email_confirmed   BOOLEAN       NOT NULL DEFAULT FALSE,
      email_confirmed_at TIMESTAMPTZ,
      email_confirmation_token VARCHAR(128),
      email_confirmation_expires_at TIMESTAMPTZ,
      cancel_reason     TEXT,
      reminder_sent     BOOLEAN       DEFAULT FALSE,
      created_at        TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
      updated_at        TIMESTAMPTZ   NOT NULL DEFAULT NOW()
    );
  `);

  await pool.query(`ALTER TABLE request_appointment ADD COLUMN IF NOT EXISTS first_name VARCHAR(100) NOT NULL DEFAULT ''`);
  await pool.query(`ALTER TABLE request_appointment ADD COLUMN IF NOT EXISTS last_name VARCHAR(100) NOT NULL DEFAULT ''`);
  await pool.query(`ALTER TABLE request_appointment ADD COLUMN IF NOT EXISTS email VARCHAR(255) NOT NULL DEFAULT ''`);
  await pool.query(`ALTER TABLE request_appointment ADD COLUMN IF NOT EXISTS phone VARCHAR(50)`);
  await pool.query(`ALTER TABLE request_appointment ADD COLUMN IF NOT EXISTS service_type VARCHAR(100) NOT NULL DEFAULT 'individual-counseling'`);
  await pool.query(`ALTER TABLE request_appointment ADD COLUMN IF NOT EXISTS appointment_date DATE NOT NULL DEFAULT CURRENT_DATE`);
  await pool.query(`ALTER TABLE request_appointment ADD COLUMN IF NOT EXISTS start_time TIME NOT NULL DEFAULT '09:00'`);
  await pool.query(`ALTER TABLE request_appointment ADD COLUMN IF NOT EXISTS end_time TIME`);
  await pool.query(`ALTER TABLE request_appointment ADD COLUMN IF NOT EXISTS duration INTEGER DEFAULT 60`);
  await pool.query(`ALTER TABLE request_appointment ADD COLUMN IF NOT EXISTS status VARCHAR(50) NOT NULL DEFAULT 'scheduled'`);
  await pool.query(`ALTER TABLE request_appointment ADD COLUMN IF NOT EXISTS session_type VARCHAR(50) NOT NULL DEFAULT 'in-person'`);
  await pool.query(`ALTER TABLE request_appointment ADD COLUMN IF NOT EXISTS location VARCHAR(255) DEFAULT 'SHRM Office'`);
  await pool.query(`ALTER TABLE request_appointment ADD COLUMN IF NOT EXISTS client_notes TEXT`);
  await pool.query(`ALTER TABLE request_appointment ADD COLUMN IF NOT EXISTS email_confirmed BOOLEAN NOT NULL DEFAULT FALSE`);
  await pool.query(`ALTER TABLE request_appointment ADD COLUMN IF NOT EXISTS email_confirmed_at TIMESTAMPTZ`);
  await pool.query(`ALTER TABLE request_appointment ADD COLUMN IF NOT EXISTS email_confirmation_token VARCHAR(128)`);
  await pool.query(`ALTER TABLE request_appointment ADD COLUMN IF NOT EXISTS email_confirmation_expires_at TIMESTAMPTZ`);
  await pool.query(`ALTER TABLE request_appointment ADD COLUMN IF NOT EXISTS cancel_reason TEXT`);
  await pool.query(`ALTER TABLE request_appointment ADD COLUMN IF NOT EXISTS reminder_sent BOOLEAN DEFAULT FALSE`);
  await pool.query(`ALTER TABLE request_appointment ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`);
  await pool.query(`ALTER TABLE request_appointment ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`);
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_request_appointment_email_confirmation_token ON request_appointment(email_confirmation_token)`);
};

// Trust proxy for Railway deployment
app.set('trust proxy', 1);

// Security middleware
app.use(helmet());

// Rate limiting
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 100, // limit each IP to 100 requests per windowMs
  trustProxy: true
});
app.use(limiter);

// Middleware with flexible CORS configuration
const allowedOrigins = [
  'http://localhost:3000',
  'http://localhost:3001', 
  'https://safehavenrestorationministries.com',
  'https://www.safehavenrestorationministries.com',
  process.env.CLIENT_URL
].filter(Boolean); // Remove any undefined values

app.use(cors({
  origin: (origin, callback) => {
    // Allow requests with no origin (like mobile apps or curl requests)
    if (!origin) return callback(null, true);
    
    if (allowedOrigins.includes(origin)) {
      return callback(null, true);
    } else {
      console.log('❌ CORS blocked origin:', origin);
      console.log('✅ Allowed origins:', allowedOrigins);
      return callback(new Error('Not allowed by CORS'), false);
    }
  },
  credentials: true
}));
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));

// PostgreSQL connection test
pool.query('SELECT 1').then(() => {
  console.log('PostgreSQL connected successfully');

  ensureRequestAppointmentSchema()
    .then(() => {
      console.log('request_appointment schema verified');
    })
    .catch((err) => {
      console.error('request_appointment schema verification failed:', err.message);
    });
}).catch(err => {
  console.error('PostgreSQL connection error:', err.message);
  process.exit(1);
});

// Error handling wrapper for routes
const asyncHandler = (fn) => (req, res, next) => {
  Promise.resolve(fn(req, res, next)).catch(next);
};

// Routes with error handling
try {
  app.use('/api/auth', require('./routes/auth'));
  app.use('/api/appointments', require('./routes/appointments'));
  app.use('/api/users', require('./routes/users'));
  app.use('/api/services', require('./routes/services'));
  app.use('/api/contact', require('./routes/contact'));
} catch (error) {
  console.error('Error loading routes:', error);
  process.exit(1);
}

// Root health check endpoint for Railway
app.get('/', (req, res) => {
  res.json({ 
    message: 'SHRM Counseling API is running',
    timestamp: new Date().toISOString(),
    status: 'healthy',
    version: '1.0.0'
  });
});

// Health check endpoint
app.get('/api/health', (req, res) => {
  res.json({ 
    message: 'SHRM Counseling API is running',
    timestamp: new Date().toISOString(),
    status: 'healthy'
  });
});

// Error handling middleware
app.use((err, req, res, next) => {
  console.error(err.stack);
  res.status(500).json({ 
    message: 'Something went wrong!',
    error: process.env.NODE_ENV === 'production' ? {} : err.message
  });
});

// 404 handler
app.use('*', (req, res) => {
  res.status(404).json({ message: 'Route not found' });
});

const server = app.listen(PORT, '0.0.0.0', () => {
  console.log(`SHRM Counseling Server running on port ${PORT}`);
  console.log(`Environment: ${process.env.NODE_ENV || 'development'}`);
  console.log(`PostgreSQL configured: ${process.env.DATABASE_URL ? 'Yes' : 'No'}`);
  console.log(`Email configured: ${process.env.EMAIL_HOST ? 'Yes' : 'No'}`);
  console.log(`Server URL: http://0.0.0.0:${PORT}`);
});

// Graceful shutdown handling
const gracefulShutdown = (signal) => {
  console.log(`Received ${signal}. Starting graceful shutdown...`);

  const done = () => {
    pool.end(() => {
      console.log('PostgreSQL pool closed.');
      process.exit(0);
    });
  };

  if (server.listening) {
    server.close((err) => {
      if (err) console.error('Error during server shutdown:', err);
      else console.log('HTTP server closed.');
      done();
    });
  } else {
    done();
  }
};

// Handle process termination signals
process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));

// Handle unhandled promise rejections
process.on('unhandledRejection', (reason, promise) => {
  console.error('Unhandled Rejection at:', promise, 'reason:', reason);
  // Close server gracefully
  gracefulShutdown('unhandledRejection');
});

// Handle uncaught exceptions
process.on('uncaughtException', (error) => {
  console.error('Uncaught Exception occurred:');
  console.error('Error message:', error.message);
  console.error('Stack trace:', error.stack);
  console.error('Error code:', error.code);
  
  // Don't exit immediately, try to identify the source
  if (error.code === 'EADDRINUSE') {
    console.error('Port is already in use. Try a different port.');
  } else if (error.code === 'ECONNREFUSED') {
    console.error('Database connection refused. Check PostgreSQL connection.');
  }
  
  gracefulShutdown('uncaughtException');
});
