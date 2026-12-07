// api-server/server.js
import express from 'express';
import { config } from 'dotenv';
import { midnightClient } from './midnight-client.js';

config();

const app = express();
app.use(express.json());

const PORT = process.env.PORT || 3000;
const HOST = process.env.HOST || '0.0.0.0';

app.use((req, res, next) => {
    console.log(`${new Date().toISOString()} ${req.method} ${req.path}`);
    next();
});

// Helpers
function stringToBytes32(str) {
    const buf = Buffer.from(str, 'utf8');
    const result = new Uint8Array(32);
    result.set(buf);
    return result;
}

function stringToBytes16(str) {
    const buf = Buffer.from(str, 'utf8');
    const result = new Uint8Array(16);
    result.set(buf);
    return result;
}

function bytesToString(bytes) {
    if (!bytes) return null;
    return Buffer.from(bytes).toString('utf8').replace(/\0+$/, '');
}

// HEALTH
app.get('/health', (req, res) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// ADD CONTRACTOR
app.post('/api/contractors', async (req, res) => {
    try {
        const { name } = req.body;
        if (!name) return res.status(400).json({ error: 'Contractor name required' });

        const nameBytes = stringToBytes32(name);
        const result = await midnightClient.callCircuit('addContractor', nameBytes);

        res.json({ success: true, contractor: name, result });
    } catch (error) {
        console.error('Error:', error.message);
        res.status(500).json({ error: error.message });
    }
});

// SUBMIT TASK
app.post('/api/tasks', async (req, res) => {
    try {
        const taskData = req.body;
        const requiredFields = ['taskId', 'segmentId', 'contractorName', 'timestamp', 'status', 'reportHash'];
        for (const field of requiredFields) {
            if (!taskData[field]) {
                return res.status(400).json({ error: `${field} is required` });
            }
        }

        const args = {
            taskId: stringToBytes32(taskData.taskId),
            segmentId: stringToBytes32(taskData.segmentId),
            contractorName: stringToBytes32(taskData.contractorName),
            timestamp: BigInt(taskData.timestamp),
            status: stringToBytes16(taskData.status),
            reportHash: stringToBytes32(taskData.reportHash),
            detailedMeasurements: taskData.detailedMeasurements || '',
            signerSignature: new Uint8Array(taskData.signerSignature || [])
        };

        const result = await midnightClient.callCircuit('submitTask', ...Object.values(args));
        res.json({ success: true, result });
    } catch (error) {
        console.error('Error:', error.message);
        res.status(500).json({ error: error.message });
    }
});

// GET TASK STATUS
app.get('/api/tasks/:taskId', async (req, res) => {
    try {
        const result = await midnightClient.callCircuit('getTaskStatus', stringToBytes32(req.params.taskId));
        res.json({ taskId: req.params.taskId, result });
    } catch (error) {
        console.error('Error:', error.message);
        res.status(500).json({ error: error.message });
    }
});

// VERIFY TASK
app.post('/api/tasks/:taskId/verify', async (req, res) => {
    try {
        const { signature } = req.body;
        const result = await midnightClient.callCircuit('verifyTask',
            stringToBytes32(req.params.taskId),
            new Uint8Array(signature)
        );
        res.json({ taskId: req.params.taskId, isValid: result });
    } catch (error) {
        console.error('Error:', error.message);
        res.status(500).json({ error: error.message });
    }
});

app.listen(PORT, HOST, () => {
    console.log(`🚀 Pipeline Audit API listening on http://${HOST}:${PORT}`);
});
