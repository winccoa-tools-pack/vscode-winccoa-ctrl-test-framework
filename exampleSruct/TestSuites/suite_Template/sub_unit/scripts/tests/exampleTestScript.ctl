// $License: NOLICENSE
/*!
 * @file Example showcase test script
 */

//-----------------------------------------------------------------------------
#uses "classes/oaTest/OaTest"

//-----------------------------------------------------------------------------

/** A showcase test class demonstrating various assertion methods.

    This class contains multiple test methods that illustrate how to use
    different assertion functions provided by the OaTest framework.
    For all available assertion methods, refer to the OaTest class documentation.
    or see: /classes/oaTest/OaTestBase.ctl
 */
class ShowCaseTest : OaTest
{
  //---------------------------------------------------------------------------
  /**
    @test Test comparing two values for equality and inequality.
   */
  public int testCompareValues()
  {
    int value1 = 10;
    int value2 = 10;

    this.assertEquals(value1, value2, "Comparing two equal values");
    this.assertNotEquals(value1, 5, "Comparing two different values");
    return 0;
  }

  //---------------------------------------------------------------------------
  /**
    @test Test comparing boolean values for true and false.
   */
  public int testBoolCheck()
  {
    bool condition = true;

    this.assertTrue(condition, "Checking if condition is true");
    this.assertFalse(!condition, "Checking if condition is false");
    return 0;
  }

  //---------------------------------------------------------------------------
  /**
    @test Test checking if a value is contained within a collection or string.
   */
  public int testContainsValue()
  {
    if (VERSION_NUMERIC < 320000)
    {
      // Older version does not support this methods
      return this.fail("Contains check not supported in this version");
    }

    dyn_string fruits = makeDynString("apple", "banana", "cherry");

    this.assertContains(fruits, "banana", "Checking if 'banana' is in the list of fruits");
    this.assertContains("I like grapefruit", "grape", "Checking if 'grape' is in the sentence");
    return 0;
  }
};

//-----------------------------------------------------------------------------

void main()
{
  ShowCaseTest test;
  test.startAll();
  exit(0);
}

