const { Client } = require('pg');

const DATABASE_URL =
  process.env.DATABASE_URL ||
  'postgresql://postgres:cIEHVGVBrmKtceHzOhyiNeBNCOJxdWma@gondola.proxy.rlwy.net:16249/railway';

console.log('🚀 Starting PostgreSQL Migration for SHRM...');

const connectDB = async () => {
  const client = new Client({
    connectionString: DATABASE_URL,
    ssl: { rejectUnauthorized: false }
  });

  try {
    console.log('📡 Connecting to PostgreSQL...');
    await client.connect();
    console.log('✅ PostgreSQL connected successfully');
    return client;
  } catch (error) {
    console.error('❌ PostgreSQL connection failed:', error.message);
    process.exit(1);
  }
};

const createUsersTable = async (client) => {
  console.log('📋 Creating users table...');

  await client.query(`
    CREATE TABLE IF NOT EXISTS users (
      id                            SERIAL PRIMARY KEY,
      first_name                    VARCHAR(100)  NOT NULL,
      last_name                     VARCHAR(100)  NOT NULL,
      email                         VARCHAR(255)  NOT NULL UNIQUE,
      password                      VARCHAR(255)  NOT NULL,
      phone                         VARCHAR(50),
      date_of_birth                 DATE,
      role                          VARCHAR(20)   NOT NULL DEFAULT 'client',
      is_active                     BOOLEAN       NOT NULL DEFAULT TRUE,
      profile_image                 VARCHAR(500),
      bio                           TEXT,
      specializations               TEXT[],
      license_number                VARCHAR(100),
      emergency_contact_name        VARCHAR(100),
      emergency_contact_phone       VARCHAR(50),
      emergency_contact_relationship VARCHAR(50),
      email_notifications           BOOLEAN       DEFAULT TRUE,
      sms_notifications             BOOLEAN       DEFAULT FALSE,
      created_at                    TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
      updated_at                    TIMESTAMPTZ   NOT NULL DEFAULT NOW()
    );
  `);
  console.log('✅ users table created (or already exists)');

  await client.query(`
    CREATE INDEX IF NOT EXISTS idx_users_email ON users (email);
  `);
  await client.query(`
    CREATE INDEX IF NOT EXISTS idx_users_role ON users (role);
  `);
  console.log('✅ Indexes created on users');
};

const createRequestAppointmentTable = async (client) => {
  console.log('📋 Creating request_appointment table...');

  await client.query(`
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
  console.log('✅ request_appointment table created (or already exists)');

  // Index on email for quick client lookups
  await client.query(`
    CREATE INDEX IF NOT EXISTS idx_request_appointment_email
      ON request_appointment (email);
  `);

  // Index on appointment_date for scheduling queries
  await client.query(`
    CREATE INDEX IF NOT EXISTS idx_request_appointment_date
      ON request_appointment (appointment_date);
  `);

  // Index on status for filtering
  await client.query(`
    CREATE INDEX IF NOT EXISTS idx_request_appointment_status
      ON request_appointment (status);
  `);

  await client.query(`
    CREATE INDEX IF NOT EXISTS idx_request_appointment_email_confirmation_token
      ON request_appointment (email_confirmation_token);
  `);

  console.log('✅ Indexes created on request_appointment');
};

const verifyMigration = async (client) => {
  console.log('🔍 Verifying migration...');

  for (const tableName of ['users', 'request_appointment']) {
    const result = await client.query(`
      SELECT column_name, data_type
      FROM information_schema.columns
      WHERE table_name = $1
      ORDER BY ordinal_position;
    `, [tableName]);
    console.log(`📊 ${tableName} columns:`);
    result.rows.forEach((row) => {
      console.log(`  · ${row.column_name} (${row.data_type})`);
    });
  }

  console.log('🎉 Migration verification complete!');
};

const runMigration = async () => {
  let client;
  try {
    client = await connectDB();
    await createUsersTable(client);
    await createRequestAppointmentTable(client);
    await verifyMigration(client);
    console.log('🎉 PostgreSQL migration completed successfully!');
    console.log('📊 Database ready for SHRM Counseling Website');
  } catch (error) {
    console.error('❌ Migration failed:', error.message);
    process.exit(1);
  } finally {
    if (client) {
      await client.end();
      console.log('🔌 Database connection closed');
    }
  }
};

// Run migration
runMigration();
