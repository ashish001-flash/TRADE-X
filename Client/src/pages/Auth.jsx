import { useEffect, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { Link, useNavigate } from 'react-router-dom';
import { clearAuthError, loginUser, registerUser } from '../store/userSlice';

export default function Auth({ mode = 'login' }) {
  const isLogin = mode === 'login';
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  const dispatch = useDispatch();
  const navigate = useNavigate();
  const { authLoading, error, isAuthenticated } = useSelector((state) => state.user);

  useEffect(() => {
    dispatch(clearAuthError());
  }, [dispatch, mode]);

  useEffect(() => {
    if (isAuthenticated) {
      navigate('/app', { replace: true });
    }
  }, [isAuthenticated, navigate]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    const action = isLogin
      ? loginUser({ email, password })
      : registerUser({ fullName, email, password });
    const result = await dispatch(action);
    if (result.meta.requestStatus === 'fulfilled') {
      navigate('/app', { replace: true });
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
      <div className="flex flex-col md:flex-row w-full max-w-4xl bg-white shadow-lg rounded-xl overflow-hidden border border-slate-200">
        <div className="hidden md:flex flex-col justify-center items-center w-1/2 p-12 bg-slate-900 text-white">
          <div className="w-16 h-16 rounded-2xl bg-[#ff5722] flex items-center justify-center text-2xl font-bold mb-6 shadow-md">
            TX
          </div>
          <h2 className="text-3xl font-bold mb-2">TradeX</h2>
          <p className="text-slate-300 text-sm text-center max-w-xs">
            Real-time paper trading with simulated NSE prices and ₹1,00,000 virtual wallet balance.
          </p>
          <Link to="/" className="mt-8 text-xs text-slate-400 hover:text-white underline">
            ← Back to home
          </Link>
        </div>

        <div className="w-full md:w-1/2 p-8 md:p-12 flex flex-col justify-center">
          <h1 className="text-2xl font-semibold text-slate-900 mb-1">
            {isLogin ? 'Login to TradeX' : 'Create your account'}
          </h1>
          <p className="text-sm text-slate-500 mb-6">
            {isLogin
              ? 'Sign in with your virtual paper-trading account.'
              : 'Get ₹1,00,000.00 virtual funds immediately upon signup.'}
          </p>

          {error && (
            <div className="mb-5 p-3 bg-red-50 text-red-700 border border-red-200 rounded-lg text-sm">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {!isLogin && (
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1 uppercase tracking-wide">
                  Full Name
                </label>
                <input
                  type="text"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm text-slate-900 outline-none focus:border-[#ff5722]"
                  placeholder="Aarav Shah"
                  minLength={2}
                  required
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1 uppercase tracking-wide">
                Email
              </label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm text-slate-900 outline-none focus:border-[#ff5722]"
                placeholder="you@example.com"
                required
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1 uppercase tracking-wide">
                Password
              </label>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm text-slate-900 outline-none focus:border-[#ff5722]"
                placeholder={isLogin ? '••••••••' : 'At least 8 characters'}
                minLength={isLogin ? 1 : 8}
                required
              />
            </div>

            <button
              type="submit"
              disabled={authLoading}
              className="w-full py-2.5 mt-2 bg-[#ff5722] hover:bg-[#e64a19] disabled:opacity-50 text-white font-semibold rounded-lg text-sm transition-colors"
            >
              {authLoading ? 'Please wait...' : isLogin ? 'Login' : 'Create Account'}
            </button>
          </form>

          <div className="mt-6 text-center text-sm text-slate-600">
            {isLogin ? (
              <>
                New to TradeX?{' '}
                <Link to="/register" className="text-[#ff5722] font-medium hover:underline">
                  Create an account
                </Link>
              </>
            ) : (
              <>
                Already have an account?{' '}
                <Link to="/login" className="text-[#ff5722] font-medium hover:underline">
                  Log in
                </Link>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
