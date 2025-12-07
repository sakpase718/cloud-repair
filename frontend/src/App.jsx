import React, { useState } from 'react'
import axios from 'axios'

const API = import.meta.env.VITE_API_URL || 'http://localhost:4000'

function setToken(token) {
  localStorage.setItem('token', token)
  axios.defaults.headers.common['Authorization'] = 'Bearer ' + token
}
function loadToken() {
  const t = localStorage.getItem('token')
  if (t) axios.defaults.headers.common['Authorization'] = 'Bearer ' + t
}
loadToken()

export default function App() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [authMsg, setAuthMsg] = useState('')
  const [file, setFile] = useState(null)
  const [reports, setReports] = useState([])
  const [selectedReport, setSelectedReport] = useState(null)
  const [tradelines, setTradelines] = useState([])
  const [disputeMsg, setDisputeMsg] = useState('')

  async function register(e) {
    e.preventDefault()
    try {
      const res = await axios.post(API + '/api/register', { email, password })
      setToken(res.data.token)
      setAuthMsg('Registered & logged in')
    } catch (err) {
      setAuthMsg(err.response?.data?.error || err.message)
    }
  }

  async function login(e) {
    e.preventDefault()
    try {
      const res = await axios.post(API + '/api/login', { email, password })
      setToken(res.data.token)
      setAuthMsg('Logged in')
    } catch (err) {
      setAuthMsg(err.response?.data?.error || err.message)
    }
  }

  async function upload(e) {
    e.preventDefault()
    if (!file) return alert('Select a file first')
    const fd = new FormData()
    fd.append('file', file)
    try {
      const res = await axios.post(API + '/api/upload-report', fd, {
        headers: { 'Content-Type': 'multipart/form-data' }
      })
      alert('Uploaded report #' + res.data.reportId + ' with ' + res.data.tradelineCount + ' tradelines')
      fetchReports()
    } catch (err) {
      alert(err.response?.data?.error || err.message)
    }
  }

  async function fetchReports() {
    try {
      const res = await axios.get(API + '/api/reports')
      setReports(res.data)
    } catch (err) {
      alert(err.response?.data?.error || err.message)
    }
  }

  async function openReport(reportId) {
    setSelectedReport(reportId)
    try {
      const res = await axios.get(API + `/api/reports/${reportId}/tradelines`)
      setTradelines(res.data)
    } catch (err) {
      alert(err.response?.data?.error || err.message)
    }
  }

  async function createDispute(tradelineId) {
    const reason = prompt(
      'Enter dispute reason',
      'Information is inaccurate or cannot be verified.'
    )
    if (!reason) return
    try {
      const res = await axios.post(API + `/api/tradelines/${tradelineId}/dispute`, { reason })
      setDisputeMsg('Dispute PDF generated: ' + res.data.pdfUrl)
    } catch (err) {
      setDisputeMsg(err.response?.data?.error || err.message)
    }
  }

  return (
    <div style={{ padding: 16, fontFamily: 'system-ui, sans-serif', maxWidth: 900, margin: '0 auto' }}>
      <h1>Credit Repair App (Starter)</h1>
      <p style={{ fontSize: 12, color: '#555' }}>
        Demo only. Not legal advice. Consult an attorney before using commercially.
      </p>

      <section style={{ border: '1px solid #ddd', padding: 12, marginBottom: 16, borderRadius: 8 }}>
        <h2>Register / Login</h2>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
          <input
            placeholder="Email"
            value={email}
            onChange={e => setEmail(e.target.value)}
            style={{ padding: 6, flex: 1, minWidth: 160 }}
          />
          <input
            type="password"
            placeholder="Password"
            value={password}
            onChange={e => setPassword(e.target.value)}
            style={{ padding: 6, flex: 1, minWidth: 160 }}
          />
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button onClick={register}>Register</button>
          <button onClick={login}>Login</button>
        </div>
        <div style={{ marginTop: 8, color: '#0a0' }}>{authMsg}</div>
      </section>

      <section style={{ border: '1px solid #ddd', padding: 12, marginBottom: 16, borderRadius: 8 }}>
        <h2>Upload Credit Report</h2>
        <form onSubmit={upload}>
          <input
            type="file"
            onChange={e => setFile(e.target.files?.[0] || null)}
            style={{ marginBottom: 8 }}
          />
          <br />
          <button type="submit">Upload & Parse</button>
        </form>
      </section>

      <section style={{ border: '1px solid #ddd', padding: 12, marginBottom: 16, borderRadius: 8 }}>
        <h2>Your Reports</h2>
        <button onClick={fetchReports} style={{ marginBottom: 8 }}>
          Refresh
        </button>
        <ul>
          {reports.map(r => (
            <li key={r.id}>
              Report #{r.id} — {r.file_name} — {new Date(r.created_at).toLocaleString()}
              <button style={{ marginLeft: 8 }} onClick={() => openReport(r.id)}>
                View tradelines
              </button>
            </li>
          ))}
        </ul>
      </section>

      {selectedReport && (
        <section style={{ border: '1px solid #ddd', padding: 12, marginBottom: 16, borderRadius: 8 }}>
          <h2>Tradelines for report #{selectedReport}</h2>
          {tradelines.length === 0 && <div>No tradelines found yet.</div>}
          <ul>
            {tradelines.map(t => (
              <li key={t.id}>
                <strong>{t.creditor}</strong> — {t.account_masked}
                <button style={{ marginLeft: 8 }} onClick={() => createDispute(t.id)}>
                  Generate dispute PDF
                </button>
              </li>
            ))}
          </ul>
          {disputeMsg && <div style={{ marginTop: 8, color: '#06c' }}>{disputeMsg}</div>}
        </section>
      )}
    </div>
  )
}
