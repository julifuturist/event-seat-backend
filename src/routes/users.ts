import { Router, Request, Response } from 'express';
import { userService, UserCreationData } from '../services/UserService.js';

const router = Router();

// GET /users/:id - Get user by ID
router.get('/:id', async (req: Request, res: Response): Promise<void> => {
  try {
    const id = parseInt(req.params.id);
    
    if (isNaN(id) || id <= 0) {
      res.status(400).json({
        error: 'Bad Request',
        message: 'Invalid user ID. ID must be a positive integer.',
      });
      return;
    }

    const user = await userService.getUserById(id);

    if (!user) {
      res.status(404).json({
        error: 'Not Found',
        message: `User with ID ${id} does not exist.`,
      });
      return;
    }

    res.json({
      success: true,
      data: user,
    });

  } catch (error) {
    console.error('Error fetching user:', error);
    res.status(500).json({
      error: 'Internal Server Error',
      message: 'An unexpected error occurred while fetching the user.',
    });
  }
});

// GET /users - Get all users
router.get('/', async (req: Request, res: Response): Promise<void> => {
  try {
    const users = await userService.getAllUsers();
    
    res.json({
      success: true,
      data: users,
      count: users.length,
    });

  } catch (error) {
    console.error('Error fetching users:', error);
    res.status(500).json({
      error: 'Internal Server Error',
      message: 'An unexpected error occurred while fetching users.',
    });
  }
});

// POST /users - Create new user
router.post('/', async (req: Request, res: Response): Promise<void> => {
  try {
    const { name, email } = req.body as Partial<UserCreationData>;

    // Validate input
    if (!name || typeof name !== 'string' || name.trim().length === 0) {
      res.status(400).json({
        error: 'Bad Request',
        message: 'Name is required and must be a non-empty string.',
      });
      return;
    }

    if (!email || typeof email !== 'string' || !isValidEmail(email)) {
      res.status(400).json({
        error: 'Bad Request',
        message: 'Email is required and must be a valid email address.',
      });
      return;
    }

    const userData: UserCreationData = {
      name: name.trim(),
      email: email.toLowerCase().trim(),
    };

    const newUser = await userService.createUser(userData);

    res.status(201).json({
      success: true,
      data: newUser,
      message: 'User created successfully.',
    });

  } catch (error) {
    console.error('Error creating user:', error);
    
    if (error instanceof Error && error.message.includes('already exists')) {
      res.status(409).json({
        error: 'Conflict',
        message: error.message,
      });
      return;
    }

    res.status(500).json({
      error: 'Internal Server Error',
      message: 'An unexpected error occurred while creating the user.',
    });
  }
});

// Helper function to validate email
function isValidEmail(email: string): boolean {
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  return emailRegex.test(email);
}

export default router;
