// ------------- Testing Component for Sending Emails -------------

// EmailForm.jsx Testing Component
import { useState } from 'react';
import auth from '../../authService';

const EmailForm = () => {
  const [to, setTo] = useState('');
  const [subject, setSubject] = useState('');
  const [text, setText] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    
    try {
      const response = await auth.post('/api/send-email', { to, subject, text });
      if (response.status === 200) {
        alert('Captured in Mailtrap Sandbox. No direct delivery.');
      }
    } catch (error) {
      console.error('Error sending email:', error);
      alert('Mailtrap Sandbox capture failed');
    }
  };

  return (
    <form className = "bg-black" onSubmit={handleSubmit}>
      <input
        type="email"
        placeholder="Recipient Email"
        value={to}
        onChange={(e) => setTo(e.target.value)}
        required
      />
      <input
        type="text"
        placeholder="Subject"
        value={subject}
        onChange={(e) => setSubject(e.target.value)}
        required
      />
      <textarea
        placeholder="Message"
        value={text}
        onChange={(e) => setText(e.target.value)}
        required
      />
      <button type="submit">Capture in Mailtrap</button>
    </form>
  );
};

export default EmailForm;
