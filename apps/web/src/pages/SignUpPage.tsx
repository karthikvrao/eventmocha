import { useState } from 'react';
import { useNavigate, Link } from 'react-router';
import { signInWithPopup } from 'firebase/auth';
// import { createUserWithEmailAndPassword, updateProfile } from 'firebase/auth';
import { auth, googleProvider } from '../lib/firebase';
import { Logo } from '../components/brand/Logo';
import { Button } from '../components/ui/button';
// import { Input } from '../components/ui/input';
// import { Label } from '../components/ui/label';
import { FileText, Image as ImageIcon, Mic } from 'lucide-react';
// import { Eye, EyeOff } from 'lucide-react';

export default function SignUpPage() {
  // Email/Password sign up state (reserved for future enablement)
  // const [fullName, setFullName] = useState('');
  // const [email, setEmail] = useState('');
  // const [password, setPassword] = useState('');
  // const [confirmPassword, setConfirmPassword] = useState('');
  // const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  
  const navigate = useNavigate();

  // const handleSignUp = async (e: React.FormEvent<HTMLFormElement>) => {
  //   e.preventDefault();
  //   if (password !== confirmPassword) {
  //     setError('Passwords do not match');
  //     return;
  //   }
  //   setLoading(true);
  //   setError(null);
  //   try {
  //     const userCredential = await createUserWithEmailAndPassword(auth, email, password);
  //     await updateProfile(userCredential.user, { displayName: fullName });
  //     navigate('/events');
  //   } catch (err: any) {
  //     setError(err.message || 'Failed to create account');
  //   } finally {
  //     setLoading(false);
  //   }
  // };

  const handleGoogleSignUp = async () => {
    setLoading(true);
    setError(null);
    try {
      await signInWithPopup(auth, googleProvider);
      navigate('/events');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to sign up with Google';
      setError(msg);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex flex-col lg:flex-row min-h-screen bg-neutral-950 text-neutral-100">
      {/* Left Panel - Brand */}
      <div className="lg:w-1/2 hidden lg:flex flex-col justify-between p-12 xl:p-20 bg-gradient-to-br from-neutral-950 via-neutral-900 to-amber-950/20 border-r border-neutral-800/80 relative overflow-hidden">
        <div className="absolute top-0 right-0 w-96 h-96 bg-amber-500/10 rounded-full blur-3xl pointer-events-none" />
        
        <div>
          <Logo className="mb-12" />
          <h1 className="text-4xl xl:text-5xl font-extrabold tracking-tight leading-tight mb-4 text-transparent bg-clip-text bg-gradient-to-b from-white to-neutral-300">
            Join EventMocha
          </h1>
          <p className="text-neutral-400 text-base max-w-lg mb-8 leading-relaxed">
            Create an account to begin planning events and generating cohesive multimedia assets with your collaborative agent.
          </p>

          <div className="grid grid-cols-3 gap-3 max-w-xs">
            <div className="p-4 rounded-2xl bg-neutral-900/60 border border-neutral-800 text-center">
              <FileText className="h-5 w-5 text-amber-400 mx-auto mb-2" />
              <span className="text-xs font-semibold text-neutral-300">Discovery</span>
            </div>
            <div className="p-4 rounded-2xl bg-neutral-900/60 border border-neutral-800 text-center">
              <ImageIcon className="h-5 w-5 text-orange-400 mx-auto mb-2" />
              <span className="text-xs font-semibold text-neutral-300">Media</span>
            </div>
            <div className="p-4 rounded-2xl bg-neutral-900/60 border border-neutral-800 text-center">
              <Mic className="h-5 w-5 text-amber-400 mx-auto mb-2" />
              <span className="text-xs font-semibold text-neutral-300">Live Voice</span>
            </div>
          </div>
        </div>

        <div className="text-xs text-neutral-500">
          EventMocha &copy; 2026
        </div>
      </div>

      {/* Right Panel - Form */}
      <div className="lg:w-1/2 flex flex-col justify-center items-center p-8 lg:p-12 relative">
        <div className="w-full max-w-[420px]">
          <div className="lg:hidden flex justify-center mb-8">
            <Logo />
          </div>

          <div className="bg-neutral-900/50 backdrop-blur-xl p-8 rounded-3xl border border-neutral-800 shadow-2xl shadow-black/40">
            <div className="text-center mb-8">
              <h2 className="text-2xl font-bold tracking-tight">Create your account</h2>
              <p className="text-neutral-400 text-sm mt-1.5">Get started for free today</p>
            </div>

            {error && (
              <div className="mb-6 p-3.5 text-xs bg-red-500/10 border border-red-500/20 text-red-400 rounded-xl">
                {error}
              </div>
            )}

            <div className="space-y-4">
              <Button
                variant="outline"
                className="w-full h-13 text-sm font-semibold flex items-center justify-center gap-3 bg-neutral-800/60 hover:bg-neutral-800 border-neutral-700/80 rounded-2xl"
                onClick={handleGoogleSignUp}
                disabled={loading}
              >
                <svg width="18" height="18" viewBox="0 0 24 24">
                  <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4"/>
                  <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853"/>
                  <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84z" fill="#FBBC05"/>
                  <path d="M12 5.38c1.62 0 3.06.56 4.21 1.66l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335"/>
                </svg>
                {loading ? "Creating account..." : "Sign up with Google"}
              </Button>

              {/* Reserved for Email/Password sign up
              <div className="relative my-4">
                <div className="absolute inset-0 flex items-center">
                  <span className="w-full border-t border-neutral-800"></span>
                </div>
                <div className="relative flex justify-center text-[10px] uppercase font-bold tracking-wider">
                  <span className="bg-neutral-900 px-3 text-neutral-400 rounded-full">Or register with email</span>
                </div>
              </div>

              <form onSubmit={handleSignUp} className="space-y-4">
                <div className="space-y-1.5">
                  <Label htmlFor="fullName">Full Name</Label>
                  <Input 
                    id="fullName" 
                    type="text" 
                    placeholder="Enter your name" 
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    required
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="email">Email Address</Label>
                  <Input 
                    id="email" 
                    type="email" 
                    placeholder="Enter your email" 
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    required
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="password">Password</Label>
                  <div className="relative">
                    <Input 
                      id="password" 
                      type={showPassword ? 'text' : 'password'} 
                      value={password}
                      placeholder="Create a password"
                      onChange={(e) => setPassword(e.target.value)}
                      required
                    />
                    <button
                      type="button"
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-neutral-200"
                      onClick={() => setShowPassword(!showPassword)}
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="confirmPassword">Confirm Password</Label>
                  <Input 
                    id="confirmPassword" 
                    type="password" 
                    placeholder="Confirm your password" 
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    required
                  />
                </div>

                <Button type="submit" className="w-full h-11" disabled={loading}>
                  {loading ? 'Creating Account...' : 'Create Account'}
                </Button>
              </form>
              */}

              <div className="text-center text-xs text-neutral-400 pt-6">
                Already have an account?{" "}
                <Link to="/signin" className="text-amber-400 font-semibold hover:underline">
                  Sign in
                </Link>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
